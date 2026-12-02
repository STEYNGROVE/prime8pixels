import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { digest, json, readJson } from '../lib/http.mjs';
import {
  cookieName, decodeBase64url, encodeBase64url, equalHash, nowSeconds, opaqueToken,
  ownerConfigured, ownerSession, pinHash, randomHex, sessionLifetime, verifyOwnerAccess,
} from '../lib/owner-access.mjs';

const lockSeconds = 15 * 60;
const challengeSeconds = 180;
const validPin = value => typeof value === 'string' && /^[0-9]{4}$/.test(value);

function withSession(data, token, maxAge) {
  const response = json(data);
  response.headers.set('Set-Cookie', `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Strict`);
  return response;
}

function locked(seconds) {
  const response = json({ error: 'PIN temporarily locked' }, 429);
  response.headers.set('Retry-After', String(Math.max(1, seconds)));
  return response;
}

async function startSession(db, subject, generation, now, verifiedPin = false) {
  const token = randomHex();
  const [session] = await db.batch([
    db.prepare(`
      INSERT INTO owner_sessions (token_hash,subject,generation,expires_at,pin_verified_at)
      SELECT ?,?,generation,?,? FROM owner_auth WHERE id=1 AND generation=?
      RETURNING token_hash
    `).bind(await digest(token), subject, now + sessionLifetime, verifiedPin ? now : null, generation),
    db.prepare('DELETE FROM owner_sessions WHERE expires_at<=?').bind(now),
  ]);
  return session.results.length ? withSession({ signedIn: true }, token, sessionLifetime) : json({ error: 'Try again' }, 409);
}

async function verifyPin(db, env, subject, state, pin, now) {
  if (!state.pin_hash) return json({ error: 'PIN setup required' }, 409);
  if (state.locked_until > now) return locked(state.locked_until - now);
  if (!validPin(pin)) return json({ error: 'Enter four digits' }, 400);
  const matches = equalHash(await pinHash(pin, state.pin_salt, env.OWNER_PIN_PEPPER), state.pin_hash);
  const updated = await db.prepare(`
    UPDATE owner_auth SET
      failed_attempts=CASE WHEN ?1=1 THEN 0 WHEN locked_until>0 THEN 1 ELSE failed_attempts+1 END,
      locked_until=CASE WHEN ?1=0 AND locked_until=0 AND failed_attempts>=4 THEN ?2+?3 ELSE 0 END
    WHERE id=1 AND generation=?4 AND locked_until<=?2
    RETURNING locked_until
  `).bind(Number(matches), now, lockSeconds, state.generation).first();
  if (!updated) {
    const current = await db.prepare('SELECT locked_until FROM owner_auth WHERE id=1').first();
    return current.locked_until > now ? locked(current.locked_until - now) : json({ error: 'Try again' }, 409);
  }
  if (updated.locked_until > now) return locked(updated.locked_until - now);
  if (!matches) return json({ error: 'Incorrect PIN' }, 401);
  return startSession(db, subject, state.generation, now, true);
}

async function enrollPin(db, env, state, pin, now) {
  if (!validPin(pin)) return json({ error: 'Enter four digits' }, 400);
  if (state.pin_hash || state.enrollment_expires <= now) return json({ error: 'Enrollment is closed' }, 403);
  const salt = randomHex(16);
  const hash = await pinHash(pin, salt, env.OWNER_PIN_PEPPER);
  const enrolled = await db.prepare(`
    UPDATE owner_auth SET pin_salt=?,pin_hash=?,generation=generation+1,enrollment_expires=0,
      recovery_hash=NULL,recovery_expires=NULL
    WHERE id=1 AND pin_hash IS NULL AND enrollment_expires>? RETURNING generation
  `).bind(salt, hash, now).first();
  return enrolled ? json({ enrolled: true }) : json({ error: 'Enrollment is closed' }, 403);
}

async function resetPin(db, env, body, now) {
  if (!validPin(body.pin) || !opaqueToken(body.code)) return json({ error: 'Invalid setup or recovery details' }, 400);
  const recoveryHash = await digest(body.code);
  const grant = await db.prepare('SELECT 1 FROM owner_auth WHERE id=1 AND recovery_hash=? AND recovery_expires>?')
    .bind(recoveryHash, now).first();
  if (!grant) return json({ error: 'Invalid or expired recovery code' }, 403);
  const salt = randomHex(16);
  const hash = await pinHash(body.pin, salt, env.OWNER_PIN_PEPPER);
  const [changed] = await db.batch([
    db.prepare(`
      UPDATE owner_auth SET pin_salt=?,pin_hash=?,generation=generation+1,failed_attempts=0,locked_until=0,
        recovery_hash=NULL,recovery_expires=NULL,enrollment_expires=0,commercial_verified_at=NULL
      WHERE id=1 AND recovery_hash=? AND recovery_expires>? RETURNING generation
    `).bind(salt, hash, recoveryHash, now),
    ...['owner_sessions', 'owner_passkeys', 'owner_challenges'].map(table => db.prepare(`
      DELETE FROM ${table} WHERE generation<(SELECT generation FROM owner_auth WHERE id=1)
    `)),
  ]);
  return changed.results.length ? withSession({ reset: true }, '', 0) : json({ error: 'Invalid or expired recovery code' }, 403);
}

async function passkeyOptions(db, state, subject, session, url, now, registration) {
  if (!state.pin_hash) return json({ error: 'PIN setup required' }, 409);
  if (registration && (!session?.pin_verified_at || now - session.pin_verified_at > 300)) {
    return json({ error: 'Sign in with the PIN to add a passkey' }, 403);
  }
  const { results } = await db.prepare('SELECT id FROM owner_passkeys WHERE generation=?')
    .bind(state.generation).all();
  const credentials = results.map(({ id }) => ({ id }));
  if (registration && credentials.length >= 10) return json({ error: 'Passkey limit reached' }, 409);
  if (!registration && !credentials.length) return json({ error: 'No passkey enrolled' }, 409);
  const options = registration
    ? await generateRegistrationOptions({
      rpName: 'prime8pixels', rpID: url.hostname, userName: 'owner',
      userID: new TextEncoder().encode(await digest(subject)),
      attestationType: 'none', supportedAlgorithmIDs: [-7, -257],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      excludeCredentials: credentials,
    })
    : await generateAuthenticationOptions({
      rpID: url.hostname, allowCredentials: credentials, userVerification: 'required',
    });
  await db.batch([
    db.prepare('DELETE FROM owner_challenges WHERE expires_at<=?').bind(now),
    db.prepare(`
      INSERT INTO owner_challenges (challenge,purpose,subject,generation,session_hash,expires_at)
      SELECT ?,?, ?,generation,?,? FROM owner_auth WHERE id=1 AND generation=?
    `).bind(options.challenge, registration ? 'register' : 'authenticate', subject,
      registration ? session.token_hash : null, now + challengeSeconds, state.generation),
  ]);
  return json(options);
}

async function verifyPasskey(db, state, subject, session, url, now, registration, response) {
  try {
    if (registration && (!session?.pin_verified_at || now - session.pin_verified_at > 300)) {
      return json({ error: 'Sign in with the PIN to add a passkey' }, 403);
    }
    const clientData = JSON.parse(new TextDecoder().decode(decodeBase64url(response.response.clientDataJSON)));
    if (typeof clientData.challenge !== 'string') return json({ error: 'Passkey verification failed' }, 401);
    const used = await db.prepare(`
      DELETE FROM owner_challenges
      WHERE challenge=? AND purpose=? AND subject=? AND generation=? AND session_hash IS ? AND expires_at>?
      RETURNING challenge
    `).bind(clientData.challenge, registration ? 'register' : 'authenticate', subject, state.generation,
      registration ? session.token_hash : null, now).first();
    if (!used) return json({ error: 'Passkey challenge expired' }, 401);
    const expectation = {
      response, expectedChallenge: used.challenge, expectedOrigin: url.origin,
      expectedRPID: url.hostname, requireUserVerification: true,
    };
    if (registration) {
      const result = await verifyRegistrationResponse(expectation);
      if (!result.verified) return json({ error: 'Passkey verification failed' }, 401);
      const { id, publicKey, counter } = result.registrationInfo.credential;
      const saved = await db.prepare(`
        INSERT INTO owner_passkeys (id,public_key,counter,generation)
        SELECT ?,?,?,generation FROM owner_auth WHERE id=1 AND generation=?
        AND (SELECT COUNT(*) FROM owner_passkeys WHERE generation=?)<10
        AND EXISTS (SELECT 1 FROM owner_sessions WHERE token_hash=? AND expires_at>?)
        ON CONFLICT(id) DO NOTHING RETURNING id
      `).bind(id, encodeBase64url(publicKey), counter, state.generation, state.generation, session.token_hash, now).first();
      return saved ? json({ registered: true }) : json({ error: 'Passkey could not be saved' }, 409);
    }

    const key = await db.prepare('SELECT * FROM owner_passkeys WHERE id=? AND generation=?')
      .bind(response.id, state.generation).first();
    if (!key) return json({ error: 'Passkey verification failed' }, 401);
    const result = await verifyAuthenticationResponse({
      ...expectation, credential: { id: key.id, publicKey: decodeBase64url(key.public_key), counter: key.counter },
    });
    if (!result.verified) return json({ error: 'Passkey verification failed' }, 401);
    const changed = await db.prepare(`
      UPDATE owner_passkeys SET counter=? WHERE id=? AND generation=? AND counter=? RETURNING id
    `).bind(result.authenticationInfo.newCounter, key.id, state.generation, key.counter).first();
    if (!changed) return json({ error: 'Try again' }, 409);
    return startSession(db, subject, state.generation, now);
  } catch {
    return json({ error: 'Passkey verification failed' }, 401);
  }
}

function ownerRecovery(status, af) {
  const title = af ? 'Eienaar-aanmelding' : 'Owner sign-in';
  const message = status === 403
    ? (af ? 'Ons kon nie jou Cloudflare Access-sessie bevestig nie. Maak hierdie skakel in ’n nuwe Chrome-incognito-oortjie oop en meld met die gemagtigde eienaarrekening aan.' : 'We couldn’t verify your Cloudflare Access session. Open this link in a new Chrome Incognito tab and sign in with the authorized owner account.')
    : (af ? 'Eienaar-aanmelding is tydelik onbeskikbaar. Probeer weer of kontak jou Cloudflare-administrateur.' : 'Owner sign-in is temporarily unavailable. Try again or contact your Cloudflare administrator.');
  const retry = af ? 'Probeer weer' : 'Try again';
  return new Response(`<!doctype html><html lang="${af ? 'af' : 'en'}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title><link rel="stylesheet" href="/launch.css"></head>
    <body><main><h1>${title}</h1><p>${message}</p>
    <a href="/api/owner-auth?continue=command${af ? '&amp;lang=af' : ''}">${retry}</a>
    </main></body></html>`, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  } });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const continuing = request.method === 'GET' && url.searchParams.get('continue') === 'command';
  const af = url.searchParams.get('lang') === 'af';
  const failure = (error, status) => continuing ? ownerRecovery(status, af) : json({ error }, status);
  if (env.OWNER_AUTH_ENABLED !== 'true') return continuing ? ownerRecovery(503, af) : json({ enabled: false }, 404);
  if (!ownerConfigured(env) || !env.STUDIO_DB) return failure('Owner login unavailable', 503);
  if (url.host !== env.OWNER_ACCESS_HOST) {
    if (continuing) {
      const path = '/api/owner-auth?continue=command' + (af ? '&lang=af' : '');
      return new Response(null, { status: 303, headers: { Location: 'https://' + env.OWNER_ACCESS_HOST + path, 'Cache-Control': 'no-store' } });
    }
    return request.method === 'GET' ? json({ ownerHost: env.OWNER_ACCESS_HOST }) : json({ error: 'Owner access required' }, 403);
  }

  try {
    const now = nowSeconds();
    const access = await verifyOwnerAccess(request, env, now);
    if (!access.subject) {
      if (continuing) console.warn('Owner Access verification failed', access);
      return failure('Owner Access identity required', 403);
    }
    const { subject } = access;
    if (continuing) {
      return new Response(null, { status: 303, headers: { Location: af ? '/af/command' : '/command', 'Cache-Control': 'no-store' } });
    }
    const db = env.STUDIO_DB;
    const state = await db.prepare('SELECT * FROM owner_auth WHERE id=1').first();
    const session = await ownerSession(request, db, subject, now);
    if (request.method === 'GET') {
      const passkey = await db.prepare('SELECT 1 FROM owner_passkeys WHERE generation=? LIMIT 1').bind(state.generation).first();
      return json({ signedIn: Boolean(session), enrolled: Boolean(state.pin_hash), enrollmentOpen: !state.pin_hash && state.enrollment_expires > now, passkey: Boolean(passkey) });
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await readJson(request, 24000);
    if (!body || typeof body !== 'object') return json({ error: 'Invalid request' }, 400);
    switch (body.action) {
      case 'enroll': return await enrollPin(db, env, state, body.pin, now);
      case 'pin': return await verifyPin(db, env, subject, state, body.pin, now);
      case 'reset': return await resetPin(db, env, body, now);
      case 'logout':
        if (session) await db.prepare('DELETE FROM owner_sessions WHERE token_hash=?').bind(session.token_hash).run();
        return withSession({ signedIn: false }, '', 0);
      case 'register-options': return await passkeyOptions(db, state, subject, session, url, now, true);
      case 'register': return await verifyPasskey(db, state, subject, session, url, now, true, body.response);
      case 'passkey-options': return await passkeyOptions(db, state, subject, session, url, now, false);
      case 'passkey': return await verifyPasskey(db, state, subject, session, url, now, false, body.response);
      default: return json({ error: 'Invalid action' }, 400);
    }
  } catch {
    return failure('Owner login unavailable', 503);
  }
}
