import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as prime from '../functions/api/prime.js';
import * as portal from '../functions/api/projects.js';
import * as leads from '../functions/api/leads.js';
import * as conversion from '../functions/api/conversions.js';
import * as prospects from '../functions/api/prospects.js';
import * as marketing from '../functions/api/marketing.js';
import * as maintenance from '../functions/api/maintenance.js';
import { discover, nextDelay } from '../functions/lib/discovery.mjs';
import { reviewCsv, fromAudit, qualify } from '../site/opportunity-model.mjs';
import * as workspace from '../functions/api/workspace.js';
import { renderWebsite } from '../site/factory-model.mjs';
import * as delivery from '../functions/api/delivery.js';
import { calculateQuote } from '../site/pricing.mjs';
import * as specialistApi from '../functions/api/specialists.js';
import { specialists } from '../functions/lib/specialist-catalog.mjs';
import * as commercial from '../functions/api/commercial.js';
import { demoCatalogue, demoValues } from '../site/demos.mjs';
import { certificationActive } from '../functions/lib/specialist-catalog.mjs';
import { publicUrl, auditOwn } from '../functions/api/audit.js';
import { digest, takeQuota } from '../functions/lib/http.mjs';

const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=on');
const migrationDirectory =
  new URL('../migrations/',import.meta.url);

for (const migration of readdirSync(
  migrationDirectory
).filter(name=>name.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(
    new URL(migration,migrationDirectory),
    'utf8'
  ));
}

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
    assert.equal(options.redirect, 'manual');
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

for (const candidate of [
  'http://prime8pixels.pages.dev/', 'https://127.0.0.1/', 'https://[::1]/',
  'https://169.254.169.254/', 'https://2130706433/', 'https://localhost/',
  'https://service.internal/', 'https://user@prime8pixels.pages.dev/',
  'https://prime8pixels.pages.dev:8443/', 'https://prime8pixels.pages.dev/?token=a',
  'https://prime8pixels.pages.dev/#fragment',
]) assert.equal(publicUrl(candidate), null, candidate);
const approved = publicUrl(origin + '/studio');
let outgoing = [];
await assert.rejects(auditOwn(approved, async (url, options) => {
  outgoing.push([url, options.redirect]);
  return new Response(null, { status: 302, headers: { Location: 'https://other.example.com/' } });
}, class {}), /redirect denied/);
assert.deepEqual(outgoing, [[origin + '/studio', 'manual']]);
outgoing = [];
await assert.rejects(auditOwn(publicUrl('https://other.example.com/'), async url => outgoing.push(url), class {}), /origin denied/);
assert.deepEqual(outgoing, []);

const prospectEnv = { ...env, PROSPECTS_ENABLED: 'true' };
const prospectData = { name: 'Fixture business', source: 'https://www.openstreetmap.org/node/1',
  evidence: 'Fixture observation.', opportunity: 'Fixture opportunity.', reviewed: true };
const save = (data, token) => prospects.onRequestPost({ env: prospectEnv, request: makeRequest('prospects', { data, token }) });
assert.equal((await save(prospectData, customer)).status, 401);
assert.equal((await save({ ...prospectData, reviewed: false }, operator)).status, 400);
assert.equal((await save(prospectData, operator)).status, 201);
assert.equal((await save({ ...prospectData, source: prospectData.source + '/' }, operator)).status, 409);
assert.equal((await prospects.onRequestGet({ env: prospectEnv, request: makeRequest('prospects', { token: customer }) })).status, 401);
const reviewed = await prospects.onRequestGet({ env: prospectEnv, request: makeRequest('prospects', { token: operator }) });
assert.equal((await reviewed.json()).prospects[0].source_url, prospectData.source);
console.log('Audit origin and redirect protections, prospect permissions and duplicate prevention passed');

const eventEnv = { ...env, CONVERSIONS_ENABLED: 'true' };
const track = data => conversion.onRequestPost({ env: eventEnv, request: makeRequest('conversions', { data }) });
assert.equal((await track({ consent: false, event: 'proposal' })).status, 400);
assert.equal((await track({ consent: true, event: 'other' })).status, 400);
assert.equal((await track({ consent: true, event: 'proposal' })).status, 204);
assert.deepEqual({ ...sql.prepare('SELECT event,count FROM conversion_totals').get() }, { event: 'proposal', count: 1 });
console.log('Anonymous conversion aggregation and opt-in checks passed');

const quoteReview = reviewCsv('name,source,evidence,opportunity\n"Fixture, One",https://prime8pixels.pages.dev/studio,Observed,Review\nDuplicate,https://prime8pixels.pages.dev/studio/,Old,Review\nUnsafe,javascript:alert(1),Observed,Review');
assert.equal(quoteReview.length, 1);
assert.equal(quoteReview[0].name, 'Fixture, One');
assert.deepEqual(qualify('catalogue'), { packageIndex: 1, needsShop: true });
assert.deepEqual(fromAudit({ source: 'edge', status: 200, truncated: false, html: { viewport: false, titles: 0, description: false } }),
  [{ kind: 'mobile', indicator: 'viewport' }, { kind: 'seo', indicator: 'title' }]);
assert.deepEqual(fromAudit({ source: 'edge', status: 200, truncated: true, html: {} }), []);
const htmlSignals = { viewport: true, titles: 1, description: true, signals: {
  booking: 0, catalogue: 0, enquiry: 0, forms: 0, modified: '2020-01-01T00:00:00Z',
} };
assert.deepEqual(fromAudit({ source: 'edge', status: 200, truncated: false, html: htmlSignals })
  .map(item => item.kind), ['booking', 'catalogue', 'enquiry', 'outdated']);
assert.equal(nextDelay(1, 429, '600', now, 0), 600);

const fetches = [];
const fixtureListing = { type: 'node', id: 12, tags: { name: 'Fixture', website: 'https://prime8pixels.pages.dev' } };
const discoveryEnv = { STUDIO_DB: db };
const fallback = await discover(discoveryEnv, 'food', now, async url => {
  fetches.push(new URL(url).hostname);
  if (fetches.length === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '600' } });
  return Response.json({ elements: [fixtureListing, fixtureListing] });
});
assert.deepEqual(fetches, ['overpass-api.de', 'overpass.private.coffee']);
assert.equal(fallback.provider, 'private-coffee');
assert.equal(fallback.entries.length, 1);
const cached = await discover(discoveryEnv, 'food', now + 10, () => assert.fail('Unexpected provider call'));
assert.equal(cached.mode, 'cache');
sql.prepare("INSERT INTO discovery_snapshots VALUES ('beauty','regional',?,?)")
  .run(now, JSON.stringify({ provider: 'regional', entries: [] }));
const imported = await discover(discoveryEnv, 'beauty', now + 10, () => assert.fail('Circuit should be open'));
assert.equal(imported.mode, 'regional');
assert.equal(imported.entries.length, 0);

const privacyEnv = { ...env, MARKETING_PRIVACY_ENABLED: 'true', MARKETING_SUBJECT_KEY: 'test-only', MAINTENANCE_KEY: 'a'.repeat(64) };
const privacyData = { email: 'test@example.com', verified: true, reference: 'test-approval', notice: '2026-11-marketing-email-verified-v1' };
const privacy = (action, data, token) => marketing.onRequestPost({ env: privacyEnv, request: makeRequest('marketing', { data: { ...data, action }, token }) });
assert.equal((await privacy('approve', privacyData, operator)).status, 409);
assert.equal((await privacy('consent', privacyData, customer)).status, 401);
const recorded = await privacy('consent', privacyData, operator);
assert.equal(recorded.status, 201);
const recoveryCode = (await recorded.json()).recoveryCode;
assert.equal((await privacy('approve', privacyData, operator)).status, 200);
assert.equal((await (await privacy('withdraw', { code: recoveryCode })).json()).completed, true);
assert.equal((await (await privacy('withdraw', { code: recoveryCode })).json()).completed, false);
assert.equal((await privacy('approve', privacyData, operator)).status, 409);
assert.equal((await privacy('consent', privacyData, operator)).status, 409);
const audit = await marketing.onRequestGet({ env: privacyEnv, request: makeRequest('marketing', { token: operator }) });
assert.deepEqual(new Set((await audit.json()).events.map(row => row.action)), new Set(['consent', 'approve', 'withdraw']));
const cleanup = token => maintenance.onRequestPost({ env: privacyEnv, request: makeRequest('maintenance', { token, method: 'POST' }) });
assert.equal((await cleanup(customer)).status, 401);
assert.equal((await cleanup(privacyEnv.MAINTENANCE_KEY)).status, 200);
console.log('Provider failover, cache and breaker, CSV qualification, consent withdrawal, suppression, approval and maintenance passed');


const htmlExport = renderWebsite({ business: '<img onerror=alert(1)>', accent: '#001122', phone: '+27 82 283 5465',
  items: 'Example\n<script>alert(1)</script>', email: 'prim8pixels777@gmail.com' });
assert.ok(htmlExport.includes('&lt;script&gt;'));
assert.ok(!htmlExport.includes('<script>'));
assert.ok(htmlExport.includes('https://wa.me/27822835465'));
assert.ok(htmlExport.includes('mailto:prim8pixels777@gmail.com'));
assert.ok(!renderWebsite({ logo: 'data:image/svg+xml;base64,Zg==' }).includes('<img'));
const workEnv = { ...env, WORKSPACE_ENABLED: 'true' };
const work = (data, token) => workspace.onRequestPost({ env: workEnv, request: makeRequest('workspace', { data, token }) });
const viewWork = token => workspace.onRequestGet({ env: workEnv, request: makeRequest('workspace', { token }) });
const business = { kind: 'invoice', state: 'open', title: 'Fixture invoice', amount: 250000, visible: false };
assert.equal((await viewWork()).status, 401);
assert.equal((await work(business, customer)).status, 403);
const secondOperator = '4'.repeat(64);
const secondCustomer = '5'.repeat(64);
insert.run(await digest(secondOperator), 'a', 'operator', now + 60);
insert.run(await digest(secondCustomer), 'b', 'customer', now + 60);
const savedInvoice = await work(business, operator);
assert.equal(savedInvoice.status, 201);
const stored = await savedInvoice.json();
assert.equal((await work({ ...business, ...stored }, secondOperator)).status, 409);
const support = { kind: 'support', state: 'open', title: 'Fixture support', amount: 0, visible: true };
assert.equal((await work(support, operator)).status, 201);
assert.deepEqual((await (await viewWork(customer)).json()).records, []);
assert.deepEqual((await (await viewWork(secondCustomer)).json()).records.map(row => row.title), ['Fixture support']);
assert.equal((await work({ ...business, ...stored, state: 'active' }, operator)).status, 200);
assert.equal((await work({ ...business, ...stored }, operator)).status, 409);
const operatorView = await (await viewWork(operator)).json();
assert.equal(operatorView.totals.invoice, 250000);
assert.equal(operatorView.events.length, 3);
console.log('Website export escaping, workspace authentication, tenant and role isolation, optimistic updates and audit passed');

const deliveryEnv = { ...env, DELIVERY_ENABLED:'true' };
const begin = { action:'create',title:'Synthetic journey',source:'https://prime8pixels.pages.dev/regions' };
const send = (data, token) => delivery.onRequestPost({env:deliveryEnv,request:makeRequest('delivery',{data,token})});
const listDelivery = token => delivery.onRequestGet({env:deliveryEnv,request:makeRequest('delivery',{token})});
assert.equal((await listDelivery()).status,401);
assert.equal((await send(begin,secondCustomer)).status,403);
const createdDelivery=await send(begin,operator);
assert.equal(createdDelivery.status,201);
let entry=await createdDelivery.json();
assert.equal((await send({...begin,source:begin.source+'/'},operator)).status,409);
assert.deepEqual((await (await listDelivery(secondCustomer)).json()).workflows,[]);
const date = new Date().toISOString().slice(0,10);
const advance = async (token, data, want, stage) => {
  const response = await send({action:'advance',id:entry.id,version:entry.version,confirmed:true,...data},token);
  assert.equal(response.status,want,JSON.stringify(await response.clone().json()));
  if (stage) {
    entry = await response.json();
    assert.equal(entry.stage,stage);
  }
};
await advance(operator,{evidence:'Synthetic source verification',observedAt:'2020-01-01',confidence:'observed'},403);
await advance(operator,{evidence:'Synthetic source verification',observedAt:date,confidence:'observed'},200,'verified');
await advance(secondOperator,{evidence:'Synthetic cross tenant review'},404);
await advance(operator,{evidence:'Synthetic audit indicator',observedAt:date,confidence:'measured',serviceFit:true},200,'qualified');
await advance(operator,{evidence:'Checked mobile and desktop exports',sourceHash:'a'.repeat(64)},200,'designed');
await advance(operator,{evidence:'Approved pricing table',plan:1,extras:['shop','shop']},403);
await advance(operator,{evidence:'Reviewed ready quotation',plan:1,extras:['shop']},422);
await advance(operator,{evidence:'Reviewed ready quotation',plan:1,extras:['shop'],commercialCosts:{labourHours:1,paymentFeeBps:200,hostingCents:10000,computeCents:0,overheadCents:5000,contingencyCents:5000}},200,'quoted');
const quotedCustomer = (await (await listDelivery(secondCustomer)).json()).workflows[0];
assert.deepEqual(Object.fromEntries(Object.entries(JSON.parse(quotedCustomer.quote)).filter(([key])=>key!=='commercialCosts')),calculateQuote(1,['shop']));
assert.equal(JSON.parse(quotedCustomer.quote).commercialCosts.eligible,true);
assert.equal(quotedCustomer.source,undefined);
assert.equal((await (await listDelivery(secondCustomer)).json()).events.length,0);
await advance(operator,{},403);
await advance(secondCustomer,{},200,'approved');
await advance(operator,{evidence:'Synthetic requirements agreed'},200,'onboarded');
await advance(operator,{evidence:'Synthetic delivery package reviewed'},200,'delivery-ready');
const complete=(await (await listDelivery(operator)).json());
assert.equal(complete.events.length,8);
assert.equal(JSON.parse(complete.events.find(event=>event.task==='review-design').evidence).artifactSha256,'a'.repeat(64));
assert.equal(sql.prepare("SELECT COUNT(*) n FROM prospects WHERE id=?").get(entry.id).n,1);
assert.equal(complete.workflows[0].score,100);
assert.equal(sql.prepare("SELECT COUNT(*) n FROM workspace_records WHERE kind='milestone' AND id=?").get(entry.id).n,1);
sql.prepare('DELETE FROM credentials WHERE token_sha256=?').run(await digest(secondCustomer));
assert.equal((await listDelivery(secondCustomer)).status,401);

const draftEnv = { ...primeEnv, QUOTA_SECRET:'structured-fixture' };
const structured = { prompt:'Draft a short website for a workshop.',lang:'af',task:'concept',consent:true,format:'structured' };
const draftRequest = data => prime.onRequestPost({env:draftEnv,request:makeRequest('prime',{data})});
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (_,options) => {
    const request=JSON.parse(options.body);
    assert.equal(request.response_format.type,'json_object');
    assert.match(request.messages[0].content,/Afrikaans/);
    return Response.json({usage:{total_tokens:87},choices:[{message:{content:JSON.stringify({
      headline:'Webwerf vir ’n werkswinkel',draft:'Kontak die werkswinkel vir besonderhede.',
      recommendations:['Wys die dienslys.'],assumptions:['Bevestig die diensgebied.'],
    })}}]});
  };
  const reply=await draftRequest(structured);
  assert.equal(reply.status,200);
  assert.equal((await reply.json()).usage.totalTokens,87);
  const good = globalThis.fetch;
  let retries = 0;
  globalThis.fetch = async (...args) => {
    retries++;
    return retries === 1 ? Response.json({error:{code:'json_validate_failed'}},{status:400}) : good(...args);
  };
  assert.equal((await draftRequest(structured)).status,200);
  assert.equal(retries,2);
  globalThis.fetch=async()=>Response.json({choices:[{message:{content:'{"unexpected":true}'}}]});
  assert.equal((await draftRequest(structured)).status,502);
} finally { globalThis.fetch = originalFetch; }
console.log('End-to-end delivery approval, credential revocation, linked milestone and validated PRIME JSON passed');

const specialistEnv={...env,PRIME_ENABLED:'true',GROQ_API_KEY:'mock',GROQ_MODEL:'mock',SPECIALISTS_ENABLED:'true'};
const specialistPost=(data,token=operator)=>specialistApi.onRequestPost({env:specialistEnv,request:makeRequest('specialists',{token,data})});
const specialistGet=token=>specialistApi.onRequestGet({env:specialistEnv,request:makeRequest('specialists',{token})});
assert.equal(Object.keys(specialists).length,21);
assert.equal(new Set(Object.values(specialists).map(spec=>spec[0])).size,9);
assert.equal((await specialistGet(customer)).status,401);
assert.equal((await specialistPost({action:'queue',specialist:'website_diagnostics',language:'en',source:'https://169.254.169.254/'})).status,400);
assert.equal((await specialistPost({action:'queue',specialist:'website_diagnostics',language:'en',source:origin+'/command'})).status,400);
assert.equal((await specialistPost({action:'queue',specialist:'copywriting',language:'en',notes:'An unconfirmed prompt'})).status,400);
assert.equal((await specialistPost({action:'queue',specialist:'copywriting',language:'en',publicConsent:true,notes:'The email is fixture@example.com'})).status,400);
const job=await (await specialistPost({action:'queue',specialist:'opportunity_scoring',language:'en',workflow:entry.id})).json();
assert.equal(job.state,'queued');
assert.equal((await specialistPost({action:'accept',id:job.id})).status,409);
assert.equal((await specialistPost({action:'run'},secondOperator)).status,200);
assert.deepEqual((await (await specialistGet(secondOperator)).json()).jobs,[]);
assert.equal((await (await specialistPost({action:'run'})).json()).state,'review');
let jobView=await (await specialistGet(operator)).json();
assert.equal(JSON.parse(jobView.jobs.find(row=>row.id===job.id).result).score,100);
assert.deepEqual(new Set(jobView.events.map(event=>event.state)),new Set(['queued','running','review']));
assert.equal((await specialistPost({action:'accept',id:job.id},secondOperator)).status,409);
assert.equal((await (await specialistPost({action:'accept',id:job.id})).json()).state,'accepted');

const priorFetch=globalThis.fetch;
try {
  let calls=0;
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    const data=JSON.parse(options.body);
    assert.match(data.messages[0].content,/brand voice/);
    calls++;
    return Response.json({usage:{total_tokens:42},choices:[{message:{content:JSON.stringify({
      headline:'Brand notes',draft:'Verified example copy.',recommendations:[],assumptions:[],
    })}}]});
  };
  const queued=await (await specialistPost({action:'queue',specialist:'brand_development',language:'en',publicConsent:true,
    notes:'Prepare a concise draft for a public furniture workshop.'})).json();
  assert.equal((await (await specialistPost({action:'run'})).json()).state,'review');
  assert.equal(calls,1);
  jobView=await (await specialistGet(operator)).json();
  assert.equal(JSON.parse(jobView.jobs.find(row=>row.id===queued.id).result).type,'groq-draft');
  const cancelled=await (await specialistPost({action:'queue',specialist:'lead_verification',language:'en',workflow:entry.id})).json();
  assert.equal((await (await specialistPost({action:'cancel',id:cancelled.id})).json()).state,'cancelled');
} finally { globalThis.fetch=priorFetch; }
const leased=await (await specialistPost({action:'queue',specialist:'lead_verification',language:'en',workflow:entry.id})).json();
sql.prepare("UPDATE specialist_jobs SET state='running',lease='fixture',lease_until=? WHERE id=?").run(now-10,leased.id);
assert.equal((await (await specialistPost({action:'run'})).json()).state,'idle');
assert.equal(sql.prepare('SELECT failure FROM specialist_jobs WHERE id=?').get(leased.id).failure,'lease-expired');

const supportEnv={...env,WORKSPACE_ENABLED:'true'};
const supportRequest=(body,token)=>workspace.onRequestPost({env:supportEnv,request:makeRequest('workspace',{data:body,token})});
const draftTicket={action:'request-support',kind:'support',state:'open',title:'Synthetic support question',
  description:'Please review the draft after setup.',visible:true,amount:0};
assert.equal((await supportRequest({...draftTicket,visible:false},customer)).status,403);
assert.equal((await supportRequest(draftTicket,customer)).status,201);
const aRecords=await (await workspace.onRequestGet({env:supportEnv,request:makeRequest('workspace',{token:customer})})).json();
assert.ok(aRecords.records.some(row=>row.title===draftTicket.title));
const bRecords=await (await workspace.onRequestGet({env:supportEnv,request:makeRequest('workspace',{token:operator})})).json();
assert.ok(!bRecords.records.some(row=>row.title===draftTicket.title));
console.log('Specialist queue, lease recovery, outbound boundaries, tenant guards and customer support passed');

const originalRunnerFetch=globalThis.fetch;
try {
  globalThis.fetch=async (url,options)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(JSON.parse(options.body).response_format.type,'json_object');
    return Response.json({choices:[{message:{content:JSON.stringify({
      headline:'Specialist contract fixture',draft:'Operator review is required.',recommendations:[],assumptions:[],
    })}}]});
  };
  const drafts=Object.entries(specialists).filter(([,plan])=>plan[1]==='groq');
  for (let offset=0; offset<drafts.length; offset+=4) {
    const tenant='specialist-contract-'+offset;
    const token=(6+offset/4).toString(16).repeat(64);
    sql.prepare('INSERT INTO tenants VALUES (?,?)').run(tenant,'Specialist contract');
    insert.run(await digest(token),tenant,'operator',now+60);
    for (const [specialist] of drafts.slice(offset,offset+4)) {
      const response=await specialistPost({action:'queue',specialist,language:'af',
        notes:'Provide an internal review draft for a fictional workshop.',
        publicConsent:true,...(specialist==='competitor_research'?{source:origin+'/regions'}:{})},token);
      assert.equal(response.status,201,specialist);
      const {id}=await response.json();
      const run=await (await specialistPost({action:'run'},token)).json();
      assert.equal(run.state,'review',specialist);
      assert.equal(JSON.parse(sql.prepare('SELECT result FROM specialist_jobs WHERE id=?').get(id).result).type,'groq-draft',specialist);
    }
  }
  globalThis.fetch=async url=>{
    assert.equal(url,origin+'/factory');
    return new Response('Authorized test fixture',{headers:{'content-type':'text/plain','content-security-policy':"default-src 'self'"}});
  };
  // No rewrite is performed for the non-HTML fixture. Workers supply the native implementation.
  globalThis.HTMLRewriter=class {};
  const auditToken='b'.repeat(64);
  sql.exec("INSERT INTO tenants VALUES ('specialist-audit-contract','Audit contract')");
  insert.run(await digest(auditToken),'specialist-audit-contract','operator',now+60);
  for (const [specialist] of Object.entries(specialists).filter(([,plan])=>plan[1]==='audit')) {
    const queued=await specialistPost({action:'queue',specialist,language:'en',source:origin+'/factory'},auditToken);
    assert.equal(queued.status,201,specialist);
    const {id}=await queued.json();
    assert.equal((await (await specialistPost({action:'run'},auditToken)).json()).state,'review',specialist);
    assert.equal(JSON.parse(sql.prepare('SELECT result FROM specialist_jobs WHERE id=?').get(id).result).type,'measurement');
  }
  for (const [specialist,kind] of [['lead_verification','operator-evidence'],['business_discovery','source-snapshot']]) {
    const queued=await specialistPost({action:'queue',specialist,language:'en',
      ...(specialist==='lead_verification'?{workflow:entry.id}:{notes:'food'})});
    assert.equal(queued.status,201,specialist);
    const {id}=await queued.json();
    assert.equal((await (await specialistPost({action:'run'})).json()).state,'review',specialist);
    assert.equal(JSON.parse(sql.prepare('SELECT result FROM specialist_jobs WHERE id=?').get(id).result).type,kind,specialist);
  }
  console.log('All 21 specialist job contracts exercised with fixtures; live Groq and measurement evidence is recorded separately');
} finally {
  delete globalThis.HTMLRewriter;
  globalThis.fetch=originalRunnerFetch;
}

assert.equal(Object.keys(demoCatalogue).length,20);
const templateHeadlines=new Set();
for (const id of Object.keys(demoCatalogue)) {
  const values=demoValues(id);
  templateHeadlines.add(values.headline);
  assert.equal(values.items.split('\n').length,3);
  assert.match(renderWebsite(values),/Sample concept for review/);
  assert.match(renderWebsite(demoValues(id,true),{af:true}),/Voorbeeldkonsep vir hersiening/);
}
assert.equal(templateHeadlines.size,20);
assert.equal(certificationActive({SPECIALIST_CERT_TENANT:'qa-certification-fixture',SPECIALIST_CERT_UNTIL:String(now+10)},'qa-certification-fixture',now),true);
assert.equal(certificationActive({SPECIALIST_CERT_TENANT:'qa-certification-fixture',SPECIALIST_CERT_UNTIL:String(now-1)},'qa-certification-fixture',now),false);
const commercialEnv={...env,COMMERCIAL_ENABLED:'true'};
const comm=(data,token=operator)=>commercial.onRequestPost({env:commercialEnv,request:makeRequest('commercial',{data,token})});
const commView=token=>commercial.onRequestGet({env:commercialEnv,request:makeRequest('commercial',{token})});
assert.equal((await commView()).status,401);
assert.equal((await comm({action:'import'},customer)).status,401);
const clarens={provider:'regional',verifiedAt:now,entries:[{name:'Synthetic listing',source:'https://www.openstreetmap.org/node/3333301'}]};
sql.prepare("INSERT INTO commercial_source_snapshots VALUES ('Clarens','food',?,?)").run(now,JSON.stringify(clarens));
const importedCommercial=await (await comm({action:'import'})).json();
assert.ok(importedCommercial.added>=1);
assert.equal((await (await comm({action:'import'})).json()).added,0);
let cview=await (await commView(operator)).json();
const candidate=cview.candidates.find(row=>row.source===clarens.entries[0].source);
assert.equal(candidate.template,'restaurant');
sql.prepare('UPDATE commercial_candidates SET captured_at=? WHERE id=?').run(now-31*86400,candidate.id);
const refreshedCommercial=await (await comm({action:'import'})).json();
assert.equal(refreshedCommercial.added,0);
assert.equal(refreshedCommercial.refreshed,1);
assert.equal((await (await commView(operator)).json()).candidates.find(row=>row.id===candidate.id).captured_at,now);
assert.equal(cview.metrics.verified,0);
assert.equal((await comm({action:'verify',id:candidate.id,confirmed:true,observedAt:date,evidence:'Direct review of the public source'} ,secondOperator)).status,404);
assert.equal((await comm({action:'verify',id:candidate.id,observedAt:date,evidence:'Direct review of the public source'})).status,400);
const verification=await comm({action:'verify',id:candidate.id,confirmed:true,observedAt:date,evidence:'Direct review of the public source'});
assert.equal(verification.status,201);
const commercialWorkflow=(await verification.json()).workflow;
assert.equal((await comm({action:'draft',id:candidate.id,confirmed:true})).status,409);
assert.equal((await comm({action:'audit',id:candidate.id,confirmed:true,permission:true,url:'http://169.254.169.254/'})).status,400);
assert.equal((await send({action:'advance',id:commercialWorkflow,version:2,confirmed:true,evidence:'A real business need would be reviewed here',observedAt:date,confidence:'observed',serviceFit:true},operator)).status,200);
assert.equal((await (await comm({action:'follow-ups'})).json()).added,1);
assert.equal((await (await comm({action:'follow-ups'})).json()).added,0);
assert.equal((await send({action:'advance',id:commercialWorkflow,version:3,confirmed:true,evidence:'Reviewed synthetic template for both layouts'},operator)).status,200);
assert.equal((await (await comm({action:'draft',id:candidate.id,confirmed:true})).json()).sent,false);
cview=await (await commView(operator)).json();
const current=cview.candidates.find(row=>row.id===candidate.id);
assert.equal(current.draft_state,'review');
assert.match(current.draft,/Synthetic listing/);
assert.equal((await comm({action:'accept-draft',id:candidate.id,confirmed:true,draft:'Different content'})).status,409);
assert.equal((await (await comm({action:'accept-draft',id:candidate.id,confirmed:true,draft:current.draft})).json()).sent,false);
const outreach={action:'outreach-eligibility',id:candidate.id,recipientRef:'a'.repeat(64),recipientVerified:true,
  lawfulBasisVerified:true,consentVerified:true,channelPermitted:true,suppressed:false};
assert.equal((await comm({...outreach,consentVerified:false})).status,403);
assert.deepEqual(await (await comm(outreach)).json(),{eligible:true,delivery:'not-sent',reason:'no outbound delivery provider is enabled in this workflow'});
assert.equal(cview.metrics.demonstrations,1);
assert.equal(cview.metrics.follow_ups,1);
assert.equal(cview.outboundEnabled,false);
assert.equal(cview.commercialPolicy.labour_rate_zar_per_hour,150);
assert.equal(cview.commercialPolicy.minimum_net_margin_bps,3000);
console.log('Twenty bilingual demonstration contracts and commercial deduplication, gates, follow-ups and audit validation passed');
