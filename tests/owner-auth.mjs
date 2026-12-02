import assert from 'node:assert/strict';
import { createOwnerFixture, fixturePin } from '../scripts/owner-test-fixture.mjs';
import { digest } from '../functions/lib/http.mjs';
import { verifyOwnerAccess } from '../functions/lib/owner-access.mjs';

const fixture = await createOwnerFixture();
const { sql, request, mint, now, customer, legacy, issueRecovery } = fixture;
const post = (action, fields, options) => request('owner-auth', { ...options, data: { action, ...fields } });
const ownerState = () => sql.prepare('SELECT * FROM owner_auth WHERE id=1').get();

try {
  let pin = fixturePin();
  assert.equal((await request('owner-auth', { jwt: null })).status, 403);
  for (const claims of [
    { sub: 'another-user' }, { email: 'another@example.test' }, { aud: ['other-app'] },
    { iss: 'https://other.cloudflareaccess.com' }, { exp: now() - 1 }, { nbf: now() + 100 },
    { service_token_id: 'service' }, { type: 'org' },
  ]) assert.equal((await post('pin', { pin }, { jwt: await mint(claims) })).status, 403);

  const wrongSignature = await mint();
  const [header, payload, signature] = wrongSignature.split('.');
  const forged = [header, payload, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.');
  assert.equal((await post('pin', { pin }, { jwt: forged })).status, 403);
  assert.equal((await post('pin', { pin }, { host: 'https://public.example.test' })).status, 403);
  assert.equal((await request('owner-auth?continue=command')).headers.get('Location'), '/command');
  const verify = (jwt, cookie) => verifyOwnerAccess(new Request(fixture.origin + '/api/owner-auth', {
    headers: { ...(jwt !== undefined && { 'Cf-Access-Jwt-Assertion': jwt }), ...(cookie && { Cookie: cookie }) },
  }), fixture.env);
  assert.equal((await verify()).reason, 'missing_jwt');
  assert.equal((await verify('malformed')).reason, 'invalid_jwt_format');
  assert.equal((await verify(await mint({ iss: 'https://other.cloudflareaccess.com' }))).reason, 'invalid_jwt_issuer');
  assert.equal((await verify(await mint({ aud: ['other-app'] }))).reason, 'invalid_jwt_audience');
  assert.equal((await verify(forged)).reason, 'invalid_jwt_signature');
  assert.deepEqual(await verify(await mint({ email: 'another@example.test' })), {
    reason: 'owner_identity_mismatch', source: 'header', accessCookiePresent: false,
    emailMatches: false, subjectMatches: true,
  });
  const accessCookie = 'CF_Authorization=' + fixture.assertion;
  const recovery = await request('owner-auth?continue=command', { jwt: null });
  assert.equal(recovery.status, 403);
  assert.match(recovery.headers.get('Content-Type'), /^text\/html/);
  assert.match(await recovery.text(), /Cloudflare Access session/);
  const cookieOptions = { jwt: null, cookie: accessCookie };
  assert.equal((await request('owner-auth?continue=command&lang=af', cookieOptions)).headers.get('Location'), '/af/command');
  assert.equal((await request('owner-auth?continue=command', { ...cookieOptions, jwt: forged })).status, 403);
  assert.equal((await request('owner-auth', { jwt: null, cookie: 'CF_Authorization=' + forged })).status, 403);
  const alternateHost = await request('owner-auth?continue=command', { host: 'https://public.example.test' });
  assert.equal(alternateHost.headers.get('Location'), fixture.origin + '/api/owner-auth?continue=command');

  assert.equal((await request('workspace', { token: legacy, jwt: null })).status, 401);
  assert.equal((await request('workspace', { token: legacy })).status, 200);

  assert.equal((await post('enroll', { pin })).status, 403);
  sql.prepare('UPDATE owner_auth SET enrollment_expires=? WHERE id=1').run(now() + 120);
  assert.equal((await post('enroll', { pin }, { jwt: null })).status, 403);
  assert.equal((await post('enroll', { pin }, { from: 'https://other.example.test' })).status, 400);
  const enrollments = await Promise.all([post('enroll', { pin }), post('enroll', { pin })]);
  assert.deepEqual(enrollments.map(response => response.status).sort(), [200, 403]);
  assert.equal(ownerState().enrollment_expires, 0);
  assert.equal((await post('enroll', { pin })).status, 403);
  sql.prepare('UPDATE owner_auth SET commercial_verified_at=? WHERE id=1').run(now());
  assert.equal(ownerState().legacy_retired, 0);

  let code = await issueRecovery();
  assert.equal((await post('reset', { pin, code }, { from: 'https://other.example.test' })).status, 400);
  const resets = await Promise.all([post('reset', { pin, code }), post('reset', { pin, code })]);
  assert.deepEqual(resets.map(response => response.status).sort(), [200, 403]);
  assert.equal(ownerState().recovery_hash, null);
  assert.equal(ownerState().pin_salt.length, 32);
  assert.equal(ownerState().pin_hash.length, 64);
  assert.equal((await post('reset', { pin, code })).status, 403);

  const wrong = String((Number(pin) + 1) % 10000).padStart(4, '0');
  const attempts = await Promise.all(Array.from({ length: 6 }, () => post('pin', { pin: wrong })));
  assert.equal(attempts.filter(response => response.status === 401).length, 4);
  assert.equal(attempts.filter(response => response.status === 429).length, 2);
  assert.equal(ownerState().failed_attempts, 5);
  assert.equal((await post('pin', { pin })).status, 429);

  sql.prepare('UPDATE owner_auth SET locked_until=? WHERE id=1').run(now() - 1);
  assert.equal((await post('pin', { pin: wrong })).status, 401);
  assert.equal(ownerState().failed_attempts, 1);
  const signedIn = await post('pin', { pin });
  assert.equal(signedIn.status, 200);
  assert.equal(ownerState().failed_attempts, 0);
  const cookieHeader = signedIn.headers.get('Set-Cookie');
  assert.match(cookieHeader, /^__Host-prime8pixels-owner=[a-f0-9]{64}; Max-Age=2592000; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  const cookie = cookieHeader.split(';')[0];
  assert.equal(sql.prepare('SELECT token_hash FROM owner_sessions').get().token_hash, await digest(cookie.split('=')[1]));
  assert.equal((await request('workspace', { cookie, jwt: null })).status, 401);
  const browserCookies = cookie + '; ' + accessCookie;
  const restored = await request('owner-auth', { jwt: null, cookie: browserCookies });
  assert.equal((await restored.json()).signedIn, true);

  assert.equal((await request('workspace', { cookie, jwt: await mint({ sub: 'another-user' }) })).status, 401);
  assert.equal((await request('workspace', { cookie, host: 'https://public.example.test' })).status, 401);
  const ownerWorkspace = await (await request('workspace', { cookie })).json();
  assert.deepEqual(ownerWorkspace.records.map(row => row.title), ['Owner record']);
  assert.equal(ownerWorkspace.role, 'operator');
  const customerWorkspace = await (await request('workspace', { token: customer, cookie, jwt: null })).json();
  assert.deepEqual(customerWorkspace.records.map(row => row.title), ['Customer record']);
  assert.equal(customerWorkspace.role, 'customer');

  const expiredSession = await post('pin', { pin });
  const expiredCookie = expiredSession.headers.get('Set-Cookie').split(';')[0];
  sql.prepare('UPDATE owner_sessions SET expires_at=? WHERE token_hash=?').run(now() - 1, await digest(expiredCookie.split('=')[1]));
  assert.equal((await request('workspace', { cookie: expiredCookie })).status, 401);
  assert.equal((await post('logout', {}, { cookie })).status, 200);
  assert.equal((await request('workspace', { cookie })).status, 401);

  const beforeReset = (await post('pin', { pin })).headers.get('Set-Cookie').split(';')[0];
  const oldSalt = ownerState().pin_salt;
  code = await issueRecovery();
  sql.prepare('UPDATE owner_auth SET recovery_expires=? WHERE id=1').run(now() - 1);
  assert.equal((await post('reset', { pin, code })).status, 403);
  code = await issueRecovery();
  const oldPin = pin;
  pin = String((Number(pin) + 2) % 10000).padStart(4, '0');
  assert.equal((await post('reset', { pin, code })).status, 200);
  assert.notEqual(ownerState().pin_salt, oldSalt);
  assert.equal((await request('workspace', { cookie: beforeReset })).status, 401);
  assert.equal((await post('pin', { pin: oldPin })).status, 401);
  assert.equal((await post('pin', { pin })).status, 200);

  sql.prepare('UPDATE owner_auth SET commercial_verified_at=? WHERE id=1').run(now());
  assert.equal(ownerState().legacy_retired, 1);
  assert.equal((await request('workspace', { token: legacy })).status, 401);
  assert.equal((await request('workspace', { token: customer, jwt: null })).status, 200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM workspace_records').get().count, 2);
  console.log('Owner authentication, concurrent lockout and recovery, session isolation, and scoped credential retirement passed');
} finally {
  fixture.close();
}
