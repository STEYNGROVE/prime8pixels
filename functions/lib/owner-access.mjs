import { digest } from './http.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const jwks = new Map();

export const cookieName = '__Host-prime8pixels-owner';
export const ownerTenant = 'prime8pixels';
export const sessionLifetime = 30 * 86400;
export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const randomHex = (length = 32) => toHex(crypto.getRandomValues(new Uint8Array(length)));
const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const fromHex = value => Uint8Array.from(value.match(/../g), byte => Number.parseInt(byte, 16));
export const opaqueToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const decodeBase64url = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
export const encodeBase64url = value => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function ownerConfigured(env) {
  return Boolean(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(env?.OWNER_ACCESS_HOST || '') && env.OWNER_ACCESS_AUD && env.OWNER_ACCESS_EMAIL &&
    env.OWNER_ACCESS_SUB && /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.OWNER_ACCESS_TEAM || '') &&
    opaqueToken(env.OWNER_PIN_PEPPER));
}

async function keysFor(issuer) {
  const cached = jwks.get(issuer);
  if (cached?.expires > Date.now()) return cached.keys;
  // Manual mode works on the Pages runtime and leaves redirects for the status check to reject.
  const response = await fetch(issuer + '/cdn-cgi/access/certs', { redirect: 'manual' });
  if (!response.ok) throw Error('Access signing keys unavailable');
  const { keys } = await response.json();
  if (!Array.isArray(keys)) throw Error('Invalid Access signing keys');
  jwks.set(issuer, { keys, expires: Date.now() + 60_000 });
  return keys;
}

export async function verifyOwnerAccess(request, env, now = nowSeconds()) {
  const url = new URL(request.url);
  if (!ownerConfigured(env) || url.protocol !== 'https:' || url.host !== env.OWNER_ACCESS_HOST) {
    return { reason: 'invalid_origin_or_configuration' };
  }
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  const assertion = header ?? cookie;
  const source = header !== null ? 'header' : cookie ? 'cookie' : 'none';
  const reject = reason => ({ reason, source, accessCookiePresent: Boolean(cookie) });

  if (assertion === undefined) return reject('missing_jwt');
  if (assertion.length > 16000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(assertion)) return reject('invalid_jwt_format');

  const issuer = 'https://' + env.OWNER_ACCESS_TEAM;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  try {
    const [header, payload, signature] = assertion.split('.');
    const { alg, kid } = JSON.parse(decoder.decode(decodeBase64url(header)));
    const claims = JSON.parse(decoder.decode(decodeBase64url(payload)));
    if (alg !== 'RS256' || typeof kid !== 'string') return reject('invalid_jwt_algorithm');
    if (claims.iss !== issuer) return reject('invalid_jwt_issuer');
    if (!Array.isArray(claims.aud) || !claims.aud.includes(env.OWNER_ACCESS_AUD)) return reject('invalid_jwt_audience');
    if (claims.type !== 'app' || claims.service_token_id) return reject('invalid_jwt_type');
    if (!Number.isInteger(claims.exp) || claims.exp <= now ||
        (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > now))) return reject('invalid_jwt_time');

    let keys;
    try {
      keys = await keysFor(issuer);
    } catch {
      return reject('signing_keys_unavailable');
    }
    const jwk = keys.find(key => key.kid === kid && key.kty === 'RSA');
    if (!jwk) return reject('unknown_signing_key');
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    if (!await crypto.subtle.verify(algorithm.name, key, decodeBase64url(signature), encoder.encode(header + '.' + payload))) {
      return reject('invalid_jwt_signature');
    }

    const emailMatches = typeof claims.email === 'string' && claims.email.toLowerCase() === env.OWNER_ACCESS_EMAIL.toLowerCase();
    const subjectMatches = claims.sub === env.OWNER_ACCESS_SUB;
    if (!emailMatches || !subjectMatches) return { ...reject('owner_identity_mismatch'), emailMatches, subjectMatches };
    return { subject: claims.sub };
  } catch {
    return reject('invalid_jwt');
  }
}

export async function accessOwner(request, env, now = nowSeconds()) {
  return (await verifyOwnerAccess(request, env, now)).subject ?? null;
}

export function sessionToken(request) {
  const value = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-prime8pixels-owner=([^;]+)/)?.[1];
  return opaqueToken(value) ? value : null;
}

export async function ownerSession(request, db, subject, now) {
  const token = sessionToken(request);
  if (!token || !subject) return null;
  return db.prepare(`
    SELECT s.token_hash,s.generation,s.pin_verified_at FROM owner_sessions s
    JOIN owner_auth a ON a.id=1 AND a.generation=s.generation
    WHERE s.token_hash=? AND s.subject=? AND s.expires_at>?
  `).bind(await digest(token), subject, now).first();
}

export async function authenticate(request, env, now = nowSeconds()) {
  const db = env.STUDIO_DB;
  const authorization = request.headers.get('Authorization');
  if (authorization) {
    const token = authorization.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) return null;
    const tokenHash = await digest(token);
    const actor = await db.prepare('SELECT tenant_id,role FROM credentials WHERE token_sha256=? AND expires_at>?')
      .bind(tokenHash, now).first();
    if (!actor) return null;
    if (actor.role === 'operator' && env?.OWNER_AUTH_ENABLED === 'true') {
      const state = await db.prepare('SELECT legacy_retired FROM owner_auth WHERE id=1').first();
      if (!state || state.legacy_retired || actor.tenant_id !== ownerTenant || !await accessOwner(request, env, now)) return null;
    }
    return { ...actor, tokenHash };
  }
  if (env?.OWNER_AUTH_ENABLED !== 'true' || !sessionToken(request)) return null;
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('Origin') !== new URL(request.url).origin) return null;
  const subject = await accessOwner(request, env, now);
  const session = await ownerSession(request, db, subject, now);
  if (!session) return null;
  return { tenant_id: ownerTenant, role: 'operator', ownerGeneration: session.generation, tokenHash: await digest(JSON.stringify(['owner-v1', env.OWNER_ACCESS_TEAM, subject])) };
}

export async function authenticateOperator(request, env, now) {
  const actor = await authenticate(request, env, now);
  return actor?.role === 'operator' ? actor : null;
}

export async function pinHash(pin, salt, pepper) {
  const key = await crypto.subtle.importKey('raw', fromHex(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const material = await crypto.subtle.sign('HMAC', key, encoder.encode('prime8pixels-owner-pin-v1:' + pin));
  const input = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 100_000,
  }, input, 256)));
}

export function equalHash(left, right) {
  let difference = 0;
  for (let index = 0; index < 64; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
