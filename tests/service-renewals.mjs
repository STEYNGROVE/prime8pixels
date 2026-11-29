import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync,readFileSync } from 'node:fs';
import { nextServiceDate, validServiceDate, prepareServiceRenewals, listServiceRenewals, changeServiceRenewal } from '../functions/lib/service-renewals.mjs';
import * as api from '../functions/api/service-renewals.js';
import { digest } from '../functions/lib/http.mjs';

const sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
for (const file of readdirSync('migrations').filter(name=>name.endsWith('.sql')).sort()) sql.exec(readFileSync('migrations/'+file,'utf8'));

const db={
 prepare(query) {
  return {bind(...args) {
   const execute=()=>{
    const stmt=sql.prepare(query);
    if (stmt.columns().length) return {results:stmt.all(...args)};
    return {results:[],meta:stmt.run(...args)};
   };
   return {execute,all:async()=>execute(),first:async()=>execute().results[0]};
  }};
 },
 async batch(statements) {
  sql.exec('BEGIN IMMEDIATE');
  try {
   const results=statements.map(statement=>statement.execute());
   sql.exec('COMMIT');
   return results;
  } catch(error) {sql.exec('ROLLBACK');throw error;}
 }
};
const tenant='test-renewal';
const other='other-renewal';
const id=crypto.randomUUID();
sql.prepare('INSERT INTO tenants VALUES (?,?)').run(tenant,'Synthetic service');
sql.prepare('INSERT INTO tenants VALUES (?,?)').run(other,'Other synthetic service');
sql.prepare(`INSERT INTO workspace_records(id,tenant_id,kind,title,state,description,amount_cents,updated_at)
 VALUES (?,?,'subscription','Synthetic Workshop','open','Monthly website service',45000,1)`).run(id,tenant);
const time=date=>Date.parse(date)/1000;
const jan=time('2028-01-30');
assert.equal(validServiceDate('2028-02-29'),true);
assert.equal(validServiceDate('2027-02-29'),false);
assert.equal(nextServiceDate('2028-01-31',31),'2028-02-29');
assert.equal(nextServiceDate('2028-02-29',31),'2028-03-31');
assert.equal(nextServiceDate('2027-12-31',31),'2028-01-31');
const change=(action,fields,now=jan,scope=tenant)=>changeServiceRenewal(db,scope,{action,id,...fields},'synthetic-operator',now);
assert.equal(await change('activate',{date:'2028-01-31'},jan,other),false);
assert.ok(await change('activate',{date:'2028-01-31'}));
assert.equal(await change('activate',{date:'2028-01-31'}),false);
assert.deepEqual(await prepareServiceRenewals(db,jan,other),{created:0});
const attempts=await Promise.all([prepareServiceRenewals(db,jan),prepareServiceRenewals(db,jan)]);
assert.equal(attempts.reduce((n,result)=>n+result.created,0),1);
let dashboard=await listServiceRenewals(db,tenant,jan);
assert.equal(dashboard.schedules[0].next_due,'2028-02-29');
assert.equal(dashboard.periods[0].status,'upcoming');
assert.equal(dashboard.periods[0].quote_state,'draft');
assert.equal(dashboard.projectedMonthlyCents,45000);
assert.equal(dashboard.projectedAnnualCents,540000);
assert.equal(await change('complete',{date:'2028-01-31'}),null);
assert.equal(await change('approve-draft',{date:'2028-01-31',monthlyCents:1}),false);
assert.ok(await change('approve-draft',{date:'2028-01-31',monthlyCents:45000}));
assert.equal(await change('approve-draft',{date:'2028-01-31',monthlyCents:45000}),false);
const feb=time('2028-02-15');
assert.equal((await listServiceRenewals(db,tenant,feb)).periods[0].status,'overdue');
assert.ok(await change('complete',{date:'2028-01-31'},feb));
assert.equal(await change('complete',{date:'2028-01-31'},feb),false);
assert.ok(await change('suspend',{revision:1},feb));
assert.equal(await change('resume',{revision:1},feb),false);
assert.deepEqual(await prepareServiceRenewals(db,feb),{created:0});
assert.equal((await listServiceRenewals(db,tenant,feb)).projectedAnnualCents,0);
const march=time('2028-03-27');
assert.ok(await change('resume',{revision:2},march));
assert.deepEqual(await prepareServiceRenewals(db,march),{created:1});
dashboard=await listServiceRenewals(db,tenant,march);
assert.equal(dashboard.schedules[0].next_due,'2028-04-30');
assert.deepEqual(dashboard.periods.map(row=>row.due_on),['2028-03-31','2028-01-31']);
assert.ok(await change('cancel',{revision:3},march));
assert.equal(await change('resume',{revision:4},march),false);
assert.equal((await listServiceRenewals(db,other,march)).periods.length,0);
assert.equal(sql.prepare('SELECT COUNT(*) count FROM service_schedule_events').get().count,6);
assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
const token='a'.repeat(64),customer='b'.repeat(64);
for (const [code,role] of [[token,'operator'],[customer,'customer']]) {
 sql.prepare('INSERT INTO credentials VALUES (?,?,?,?)').run(await digest(code),tenant,role,9999999999);
}
const origin='https://test.example';
const get=(code)=>api.onRequestGet({env:{INFINITY_ENABLED:'true',STUDIO_DB:db},request:new Request(origin+'/api/service-renewals',{
 headers:code?{Authorization:'Bearer '+code}:{}
})});
assert.equal((await get()).status,401);
assert.equal((await get(customer)).status,401);
assert.equal((await get(token)).status,200);
const denied=await api.onRequestPost({env:{INFINITY_ENABLED:'true',STUDIO_DB:db},request:new Request(origin+'/api/service-renewals',{
 method:'POST',headers:{Authorization:'Bearer '+token,Origin:'https://unrelated.example','Content-Type':'application/json'},
 body:JSON.stringify({action:'prepare',confirmed:true})
})});
assert.equal(denied.status,400);
console.log('Renewal calendar, quote approval, projected value, overdue periods, lifecycle, duplicate prevention and operator boundaries passed.');
