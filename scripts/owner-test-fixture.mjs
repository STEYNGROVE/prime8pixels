import { readFileSync, readdirSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { onRequest as ownerAuth } from '../functions/api/owner-auth.js';
import * as workspace from '../functions/api/workspace.js';
import { digest, json } from '../functions/lib/http.mjs';
import { encodeBase64url, randomHex } from '../functions/lib/owner-access.mjs';

export const fixturePin = () => String(randomInt(1000)).padStart(4, '0');

export async function createOwnerFixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  const directory = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(new URL(file, directory), 'utf8'));
  }
  const db = {
    prepare(query) {
      function bind(...args) {
        const statement = sql.prepare(query);
        const input = /\?1\b/.test(query) ? [Object.fromEntries(args.map((value, index) => [index + 1, value]))] : args;
        return {
          all: () => ({ results: statement.all(...input) }),
          first: () => statement.get(...input),
          run: () => statement.run(...input),
        };
      }
      return { bind, first: () => bind().first(), all: () => bind().all(), run: () => bind().run() };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.all());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const env = {
    OWNER_AUTH_ENABLED: 'true', OWNER_PIN_PEPPER: randomHex(), OWNER_ACCESS_HOST: 'prime8pixels-owner.test',
    OWNER_ACCESS_AUD: 'fixture-audience', OWNER_ACCESS_TEAM: 'owner-test.cloudflareaccess.com',
    OWNER_ACCESS_EMAIL: 'owner@example.test', OWNER_ACCESS_SUB: 'fixture-owner',
    WORKSPACE_ENABLED: 'true', STUDIO_DB: db, QUOTA_SECRET: randomHex(),
  };
  const origin = 'https://' + env.OWNER_ACCESS_HOST;
  const issuer = 'https://' + env.OWNER_ACCESS_TEAM;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  const { privateKey, publicKey } = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const jwk = { ...await crypto.subtle.exportKey('jwk', publicKey), kid: 'fixture' };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url === issuer + '/cdn-cgi/access/certs') {
      if (options?.redirect !== 'manual') throw Error('Expected signing-key fetch to reject redirects without following them');
      return Response.json({ keys: [jwk] });
    }
    throw Error('Unexpected fixture network request');
  };
  const now = () => Math.floor(Date.now() / 1000);
  const compact = value => encodeBase64url(new TextEncoder().encode(JSON.stringify(value)));
  async function mint(overrides = {}) {
    const jwt = compact({ alg: 'RS256', kid: jwk.kid }) + '.' + compact({
      iss: issuer, aud: [env.OWNER_ACCESS_AUD], sub: env.OWNER_ACCESS_SUB, email: env.OWNER_ACCESS_EMAIL,
      exp: now() + 600, type: 'app', ...overrides,
    });
    return jwt + '.' + encodeBase64url(new Uint8Array(await crypto.subtle.sign(algorithm, privateKey, new TextEncoder().encode(jwt))));
  }
  const assertion = await mint();
  const customer = randomHex();
  const legacy = randomHex();
  sql.exec("INSERT OR IGNORE INTO tenants (id,name) VALUES ('prime8pixels','Owner'),('customer','Customer')");
  const insert = sql.prepare('INSERT INTO credentials (token_sha256,tenant_id,role,expires_at) VALUES (?,?,?,?)');
  insert.run(await digest(customer), 'customer', 'customer', now() + 600);
  insert.run(await digest(legacy), 'prime8pixels', 'operator', now() + 600);
  sql.prepare(`INSERT INTO workspace_records
    (id,tenant_id,kind,title,state,description,customer_visible,updated_at,version)
    VALUES ('fixture-owner-record','prime8pixels','customer','Owner record','open','',0,?,1),
    ('fixture-customer-record','customer','support','Customer record','open','',1,?,1)`).run(now(), now());

  async function issueRecovery() {
    const code = randomHex();
    sql.prepare('UPDATE owner_auth SET recovery_hash=?,recovery_expires=? WHERE id=1').run(await digest(code), now() + 900);
    return code;
  }

  async function dispatch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/api/owner-auth') return ownerAuth({ request, env });
    if (path === '/api/workspace') return (request.method === 'GET' ? workspace.onRequestGet : workspace.onRequestPost)({ request, env });
    if (['/api/delivery', '/api/specialists', '/api/commercial'].includes(path)) return json({}, 503);
    return json({}, 404);
  }

  function request(path, { jwt = assertion, data, cookie, token, from = origin, host = origin } = {}) {
    return dispatch(new Request(host + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data ? { Origin: from, 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    }));
  }

  return {
    sql, env, origin, now, mint, assertion, customer, legacy, request, dispatch, issueRecovery,
    close() { globalThis.fetch = originalFetch; sql.close(); },
  };
}
