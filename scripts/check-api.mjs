import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as prime from '../functions/api/prime.js';
import * as portal from '../functions/api/projects.js';
import * as leads from '../functions/api/leads.js';
import { digest, takeQuota } from '../functions/lib/http.mjs';

const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=on');
sql.exec(readFileSync(new URL('../migrations/001-studio.sql', import.meta.url), 'utf8'));
const db = {
  prepare(query) {
    return { bind(...args) {
      const statement = sql.prepare(query);
      const positional = args.map(value => value);
      const input = query.includes('?1') ? [Object.fromEntries(positional.map((v, i) => [String(i + 1), v]))] : positional;
      return {
        async all() { return { results: statement.all(...input) }; },
        async first() { return statement.get(...input); },
        async run() { return statement.run(...input); },
      };
    } };
  },
  async batch(statements) {
    sql.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.all());
      sql.exec('COMMIT');
      return results;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  },
};
const origin = 'https://prime8pixels.pages.dev';
const now = Math.floor(Date.now() / 1000);
const makeRequest = (path, { data, token, method, requestOrigin = origin } = {}) => new Request(origin + '/api/' + path, {
  method: method ?? (data ? 'POST' : 'GET'),
  headers: {
    Origin: requestOrigin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  },
  body: data ? JSON.stringify(data) : undefined,
});
assert.equal((await prime.onRequestGet({ env: {} }).json()).enabled, false);
assert.equal((await prime.onRequestPost({ request: makeRequest('prime'), env: {} })).status, 503);
assert.equal((await portal.onRequestGet({ request: makeRequest('projects'), env: {} })).status, 503);

const key = 'fixture';
assert.equal(await takeQuota(db, 'test', now, 2, 86400, 'a', key, 1), true);
assert.equal(await takeQuota(db, 'test', now, 2, 86400, 'a', key, 1), false);
assert.equal(await takeQuota(db, 'test', now, 2, 86400, 'b', key, 1), true);
assert.equal(await takeQuota(db, 'test', now, 2, 86400, 'c', key, 1), false);

const primeEnv = {
  PRIME_ENABLED: 'true', GROQ_API_KEY: 'fixture', GROQ_MODEL: 'fixture', STUDIO_DB: db, QUOTA_SECRET: key,
};
const data = { prompt: 'Show a booking strategy.', lang: 'en', task: 'advice', consent: true };
const invoke = (body, requestOrigin) => prime.onRequestPost({
  env: primeEnv, request: makeRequest('prime', { data: body, requestOrigin }),
});
assert.equal((await invoke({ ...data, consent: false })).status, 400);
assert.equal((await invoke(data, 'https://elsewhere.example')).status, 400);
assert.equal((await invoke({ ...data, prompt: 'z'.repeat(5000) })).status, 400);
const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async (address, options) => {
    assert.equal(address, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.redirect, 'error');
    assert.equal(JSON.parse(options.body).messages[1].content, data.prompt);
    return Response.json({ choices: [{ message: { content: 'Fixture response.' } }] });
  };
  assert.deepEqual(await (await invoke(data)).json(), { answer: 'Fixture response.' });
  globalThis.fetch = async () => Response.json({}, { status: 429 });
  assert.equal((await invoke(data)).status, 429);
  globalThis.fetch = async () => { throw new Error('network unavailable'); };
  assert.equal((await invoke(data)).status, 502);
} finally {
  globalThis.fetch = realFetch;
}

const customer = '1'.repeat(64);
const operator = '2'.repeat(64);
const expired = '3'.repeat(64);
sql.exec(`
  INSERT INTO tenants VALUES ('a','A'),('b','B');
  INSERT INTO projects VALUES ('1','a','A project','Active','Review'),('2','b','B project','Active','Review');
`);
const insert = sql.prepare('INSERT INTO credentials VALUES (?, ?, ?, ?)');
insert.run(await digest(customer), 'a', 'customer', now + 60);
insert.run(await digest(operator), 'b', 'operator', now + 60);
insert.run(await digest(expired), 'b', 'operator', now - 60);
const env = { STUDIO_DB: db, PORTAL_ENABLED: 'true', CRM_ENABLED: 'true', LEADS_TENANT_ID: 'b', QUOTA_SECRET: key };
const projects = token => portal.onRequestGet({ env, request: makeRequest('projects', { token }) });
assert.equal((await projects(expired)).status, 401);
assert.equal((await projects("' OR true")).status, 401);
assert.deepEqual((await (await projects(customer)).json()).projects.map(p => p.title), ['A project']);

const subscribe = consent => leads.onRequestPost({
  env, request: makeRequest('leads', { data: { email: 'test@example.com', consent, notice: '2026-11-infinity-x-email-opt-in' } }),
});
assert.equal((await subscribe(false)).status, 400);
assert.equal((await subscribe(true)).status, 202);
const records = token => leads.onRequestGet({ env, request: makeRequest('leads', { token }) });
assert.equal((await records(customer)).status, 401);
const [lead] = (await (await records(operator)).json()).leads;
assert.equal(lead.email, 'test@example.com');
const remove = token => leads.onRequestDelete({
  env, request: makeRequest('leads', { token, method: 'DELETE', data: { id: lead.id } }),
});
assert.equal((await remove(customer)).status, 401);
assert.equal((await remove(operator)).status, 204);
assert.deepEqual((await (await records(operator)).json()).leads, []);
console.log('API flags, quotas, mocked Groq, origin and size checks, authentication, tenant isolation and consent tests passed');
