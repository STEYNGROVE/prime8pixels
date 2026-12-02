import assert from 'node:assert/strict';
import { createOwnerFixture,fixturePin } from '../scripts/owner-test-fixture.mjs';
import { onRequest } from '../functions/api/commercial-offer/[file].js';

const f=await createOwnerFixture();
try {
  const {sql,env,origin,now,request,assertion}=f;
  sql.prepare('UPDATE owner_auth SET enrollment_expires=? WHERE id=1').run(now()+300);
  const pin=fixturePin();
  assert.equal((await request('owner-auth',{data:{action:'enroll',pin}})).status,200);
  const signIn=await request('owner-auth',{data:{action:'pin',pin}});
  assert.equal(signIn.status,200);
  const cookie=signIn.headers.get('Set-Cookie').split(';')[0];
  const workflow=crypto.randomUUID();
  sql.prepare(`INSERT INTO delivery_workflows(id,tenant_id,title,source,stage,version,updated_at)
    VALUES(?, 'prime8pixels','Synthetic offer','https://example.test/','quoted',3,?)`).run(workflow,now());
  const documents={'index.html':'<h1>Synthetic private demo</h1>','entry-quotation.html':'<p>R1,000</p>','entry-agreement.html':'<p>Scope</p>'};
  sql.prepare(`INSERT INTO commercial_private_offers
    (id,tenant_id,workflow_id,quote_reference,title,quote_summary,expires_at,status,default_subject,default_message,documents_json,updated_at)
    VALUES('offer-fixture','prime8pixels',?,'TEST-1','Synthetic private offer','Synthetic test quote',?,'active','Review','Synthetic message',?,?)`)
    .run(workflow,now()+300,JSON.stringify(documents),now());
  const call=(file,{method='GET',body}={})=>onRequest({request:new Request(origin+'/api/commercial-offer/'+file,{method,
    headers:{'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie,...(body?{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'}:{})},
    body}),env,params:{file}});
  const review=await call('review');
  assert.equal(review.status,200);
  assert.match(await review.text(),/No message was sent|Record an approved contact/);
  assert.equal(review.headers.get('Cache-Control'),'private, no-store');
  const demo=await call('index.html');
  assert.equal(await demo.text(),documents['index.html']);
  const bundle=await call('bundle.zip');
  assert.equal(bundle.status,200);
  assert.equal(bundle.headers.get('Content-Type'),'application/zip');
  const approval=await call('review',{method:'POST',body:new URLSearchParams({recipient:'owner@example.test',subject:'Synthetic review',message:'Synthetic approved message',authorized:'yes'}).toString()});
  assert.equal(approval.status,200);
  assert.match(await approval.text(),/No message was sent/);
  assert.equal(sql.prepare("SELECT COUNT(*) count FROM workspace_records WHERE kind='approval'").get().count,1);
  sql.prepare("UPDATE commercial_private_offers SET expires_at=? WHERE id='offer-fixture'").run(now()-1);
  assert.equal((await call('review')).status,404);
  console.log('Private customer offer loaded from D1, owner-only access, expiry, no-store and approval-without-send: PASS');
} finally { f.close(); }
