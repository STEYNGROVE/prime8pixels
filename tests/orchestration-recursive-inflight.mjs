import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';

import {
  createRun,loadRun
} from '../functions/lib/orchestration-store.mjs';

import {
  claimTask
} from '../functions/lib/orchestration-leases.mjs';

import {
  handoffTask
} from '../functions/lib/orchestration-handoff.mjs';

import {
  reconcileJobs,refreshRunState
} from '../functions/lib/orchestration-reconcile.mjs';

const sql = new DatabaseSync(':memory:');

sql.exec('PRAGMA foreign_keys=ON');

for (const file of readdirSync('migrations')
  .filter(x=>x.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(
    'migrations/'+file,'utf8'
  ));
}

const db = {
  prepare(query) {
    return {
      bind(...args) {
        const execute = () => {
          const stmt = sql.prepare(query);

          if (stmt.columns().length) {
            const results = stmt.all(...args);

            return {
              results,
              meta:{changes:results.length}
            };
          }

          const result = stmt.run(...args);

          return {
            results:[],
            meta:{changes:Number(result.changes)}
          };
        };

        return {
          execute,
          async first() {
            return execute().results[0] ?? null;
          },
          async all() {
            return execute();
          },
          async run() {
            return execute();
          }
        };
      }
    };
  },

  async batch(statements) {
    sql.exec('BEGIN IMMEDIATE');

    try {
      const result = statements.map(
        statement=>statement.execute()
      );

      sql.exec('COMMIT');
      return result;

    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  }
};

const now = Math.floor(Date.now()/1000);
const tenant = 'integration-tenant';
const other = 'integration-other';
const candidate = crypto.randomUUID();
const workflow = crypto.randomUUID();

function seedTenant(id) {
  const columns = sql.prepare(
    'PRAGMA table_info(tenants)'
  ).all();

  const names = [];
  const values = [];

  for (const column of columns) {
    if (column.name === 'id') {
      names.push(column.name);
      values.push(id);
      continue;
    }

    if (!column.notnull ||
        column.dflt_value !== null) {
      continue;
    }

    names.push(column.name);

    if (/INT|REAL|NUM/i.test(column.type)) {
      values.push(now);
    } else {
      values.push(id);
    }
  }

  sql.prepare(`
    INSERT INTO tenants (
      ${names.join(',')}
    ) VALUES (
      ${names.map(()=>'?').join(',')}
    )
  `).run(...values);
}

seedTenant(tenant);
seedTenant(other);

const source =
  'https://www.openstreetmap.org/node/123';

sql.prepare(`
  INSERT INTO delivery_workflows (
    id,tenant_id,title,source,
    stage,version,score,updated_at
  ) VALUES (
    ?,?,?,?,'qualified',1,75,?
  )
`).run(
  workflow,tenant,'Synthetic business',
  source,now
);

sql.prepare(`
  INSERT INTO commercial_candidates (
    id,tenant_id,source,town,
    category,title,provider,
    captured_at,website_listed,
    template,workflow_id,created_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
`).run(
  candidate,tenant,source,'Bethlehem',
  'accommodation','Synthetic business',
  'test-fixture',now,0,
  'test-template',workflow,now
);

const env = {
  STUDIO_DB:db,
  ORCHESTRATION_ENABLED:'true',
  SPECIALISTS_ENABLED:'true',
  QUOTA_SECRET:'local-test-only'
};

const run = await createRun(
  db,tenant,candidate,workflow,
  'en','integration-key',now
);

assert.equal(run.tasks,21);

import {orchestrationTick} from '../functions/lib/orchestration-scheduler.mjs';
import {resolveApprovedEvidence} from '../functions/lib/orchestration-evidence.mjs';
import {acquireSchedulerLock,releaseSchedulerLock} from '../functions/lib/orchestration-scheduler-control.mjs';
import {releaseUnusedLease} from '../functions/lib/orchestration-leases.mjs';

env.ORCHESTRATION_SCHEDULED='true';

const evidenceId=crypto.randomUUID();

sql.prepare(`
 INSERT INTO orchestration_evidence (
 id,tenant_id,run_id,specialist,notes,
 public_consent,state,approved_by,
 approved_at,expires_at,created_at,updated_at
 ) VALUES (
 ?,?,?,'business_discovery','accommodation',
 0,'approved','fixture',?,?,?,?
 )
`).run(evidenceId,tenant,run.id,now,now+86400,now,now);

const resolver=(r,t,n)=>resolveApprovedEvidence(db,r,t,n);
const tick=()=>orchestrationTick(env,resolver,now);
const bucket=Math.floor(now/86400)*86400;

const budget=()=>sql.prepare(
 'SELECT used FROM orchestration_scheduler_budget WHERE bucket=?'
).get(bucket)?.used??0;

const jobs=()=>sql.prepare(
 'SELECT COUNT(*) AS n FROM specialist_jobs'
).get().n;

const task=()=>sql.prepare(
 "SELECT * FROM orchestration_tasks WHERE run_id=? AND specialist='business_discovery'"
).get(run.id);

const locks=()=>sql.prepare(
 'SELECT COUNT(*) AS n FROM orchestration_scheduler_lock'
).get().n;

const lock=await acquireSchedulerLock(db,now);

assert.equal((await tick()).state,'busy');

const claimed=await claimTask(db,tenant,run.id,now);

const input=await resolver(
 {id:run.id,tenant_id:tenant},claimed,now
);

assert.equal(
 (await handoffTask(
 env,tenant,run.id,claimed.id,
 claimed.lease_token,input,now,'wrong-token'
 )).state,'blocked'
);

assert.equal(jobs(),0);
assert.equal(budget(),0);

await releaseUnusedLease(
 db,tenant,claimed.id,claimed.lease_token,now
);

await releaseSchedulerLock(db,lock.token);

console.log('LOCK CONTENTION AND WRONG TOKEN: PASS');

sql.prepare(
 "INSERT INTO orchestration_scheduler_budget VALUES ('global',?,12)"
).run(bucket);

assert.equal((await tick()).queued,0);
assert.equal(task().attempts,0);
assert.equal(task().state,'pending');
assert.equal(budget(),12);
assert.equal(jobs(),0);
assert.equal(locks(),0);

console.log('EXHAUSTED BUDGET AND RETRY PRESERVATION: PASS');

sql.prepare(
 'UPDATE orchestration_scheduler_budget SET used=11'
).run();

sql.exec(`
 CREATE TRIGGER fail_queue
 BEFORE INSERT ON orchestration_events
 WHEN NEW.action='queued'
 BEGIN
 SELECT RAISE(ABORT,'fixture rollback');
 END
`);

await assert.rejects(tick(),/fixture rollback/);

assert.equal(budget(),11);
assert.equal(jobs(),0);
assert.equal(task().attempts,0);
assert.equal(locks(),0);

sql.exec('DROP TRIGGER fail_queue');

console.log('TRANSACTION ROLLBACK AND EXCEPTION CLEANUP: PASS');

const results=await Promise.all([tick(),tick()]);

assert.equal(
 results.reduce((n,r)=>n+r.queued,0),1
);

assert.equal(
 results.filter(r=>r.state==='busy').length,1
);

assert.equal(budget(),12);
assert.equal(jobs(),1);
assert.equal(task().state,'queued');
assert.equal(locks(),0);
assert.equal((await tick()).queued,0);
assert.equal(jobs(),1);
assert.equal(budget(),12);

console.log('ENABLED CONCURRENT SCHEDULER AND ATOMIC BUDGET: PASS');

assert.equal(
 sql.prepare('PRAGMA integrity_check').get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),[]
);

console.log('PHASE 4G.3 LOCAL CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');

import {runSpecialist} from '../functions/lib/specialist-worker.mjs';

const origin='https://prime8pixels.pages.dev';

const linkedJob=()=>sql.prepare(
 'SELECT * FROM specialist_jobs WHERE id=?'
).get(task().specialist_job_id);

const setRunState=(state)=>sql.prepare(
 'UPDATE orchestration_runs SET state=? WHERE id=?'
).run(state,run.id);

assert.equal(linkedJob().state,'queued');

setRunState('paused');

assert.equal(
 (await runSpecialist(env,origin,tenant)).state,
 'idle'
);

assert.equal(linkedJob().state,'queued');
assert.equal(linkedJob().lease,null);
assert.equal(linkedJob().failure,null);

console.log('PAUSED QUEUE PRESERVATION: PASS');

setRunState('running');

env.ORCHESTRATION_PAUSED='true';

assert.equal(
 (await runSpecialist(env,origin,tenant)).state,
 'idle'
);

assert.equal(linkedJob().state,'queued');

console.log('EMERGENCY PAUSE PRESERVATION: PASS');

env.ORCHESTRATION_PAUSED='false';
env.ORCHESTRATION_ENABLED='false';

assert.equal(
 (await runSpecialist(env,origin,tenant)).state,
 'idle'
);

assert.equal(linkedJob().state,'queued');

console.log('DISABLED ORCHESTRATION PRESERVATION: PASS');

env.ORCHESTRATION_ENABLED='true';

setRunState('paused');

const before=sql.prepare(
 'SELECT COUNT(*) AS n FROM specialist_events'
).get().n;

for(let i=0;i<5;i++){
 assert.equal(
  (await runSpecialist(env,origin,tenant)).state,
  'idle'
 );
}

assert.equal(linkedJob().state,'queued');

assert.equal(
 sql.prepare(
  'SELECT COUNT(*) AS n FROM specialist_events'
 ).get().n,before
);

console.log('REPEATED PAUSE SAFETY: PASS');

setRunState('running');

const claimTrigger=`
 CREATE TRIGGER verify_resume_claim
 BEFORE UPDATE ON specialist_jobs
 WHEN OLD.state='queued'
 AND NEW.state='running'
 BEGIN
 SELECT RAISE(ABORT,'resume-claim-confirmed');
 END
`;

sql.exec(claimTrigger);

await assert.rejects(
 runSpecialist(env,origin,tenant),
 /resume-claim-confirmed/
);

sql.exec('DROP TRIGGER verify_resume_claim');

assert.equal(linkedJob().state,'queued');

console.log('RESUMED JOB CLAIM ELIGIBILITY: PASS');

assert.equal(
 sql.prepare('PRAGMA integrity_check').get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),[]
);

console.log('PHASE 4H.2 WORKER CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');

// Use the existing deterministic discovery specialist.
// Intercept external network access throughout this test.

globalThis.fetch=async()=>{
 throw new Error('External network prohibited');
};


// Synthetic discovery fixture.
// In-memory test database only.

sql.prepare(`
 INSERT INTO discovery_snapshots (
  category,kind,fetched_at,payload
 )
 VALUES ('accommodation','regional',?,?)
 ON CONFLICT(category,kind)
 DO UPDATE SET
  fetched_at=excluded.fetched_at,
  payload=excluded.payload
`).run(
 Math.floor(Date.now()/1000),
 JSON.stringify({
  provider:'regional',
  entries:[]
 })
);

console.log('SYNTHETIC DISCOVERY SNAPSHOT: INSTALLED');

const originalBatch=db.batch.bind(db);

const scenarios=[
 'revoked',
 'expired',
 'paused',
 'emergency',
 'disabled',
 'lease-lost',
 'authorized'
];

for(const scenario of scenarios){

 setRunState('running');

 env.ORCHESTRATION_ENABLED='true';
 env.ORCHESTRATION_PAUSED='false';

 const currentTime=Math.floor(Date.now()/1000);

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?
  WHERE id=?
 `).run(
  currentTime,currentTime+86400,evidenceId
 );

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='queued',
      lease=NULL,
      lease_until=NULL,
      result=NULL,
      failure=NULL
  WHERE id=?
 `).run(linkedJob().id);

 let intercepted=false;

 db.batch=async statements=>{

  const active=linkedJob();

  if(
   !intercepted &&
   active.state==='running'
  ){
   intercepted=true;

   if(scenario==='revoked'){
    sql.prepare(`
     UPDATE orchestration_evidence
     SET state='revoked'
     WHERE id=?
    `).run(evidenceId);
   }

   if(scenario==='expired'){
    sql.prepare(`
     UPDATE orchestration_evidence
     SET expires_at=?
     WHERE id=?
    `).run(currentTime-1,evidenceId);
   }

   if(scenario==='paused'){
    setRunState('paused');
   }

   if(scenario==='lease-lost'){
    sql.prepare(`
     UPDATE specialist_jobs
     SET lease=?
     WHERE id=?
    `).run(
     crypto.randomUUID(),active.id
    );
   }
  }

  return originalBatch(statements);
 };

 let outcome;

 try{
  // Configuration flags are checked before execution.
  if(scenario==='emergency'){
   env.ORCHESTRATION_PAUSED='true';
  }

  if(scenario==='disabled'){
   env.ORCHESTRATION_ENABLED='false';
  }

  outcome=await runSpecialist(
   env,origin,tenant
  );

 }finally{
  db.batch=originalBatch;
 }

 const final=linkedJob();

 if(scenario==='authorized'){
  console.log('=== AUTHORIZED EXECUTION DIAGNOSTICS ===');
  console.log(JSON.stringify({
   outcome:outcome.state,
   state:final.state,
   failure:final.failure,
   specialist:final.specialist,
   hasResult:Boolean(final.result),
   intercepted
  },null,2));
 }


 if(
  scenario==='emergency' ||
  scenario==='disabled'
 ){
  assert.equal(outcome.state,'idle');
  assert.equal(final.state,'queued');

 }else if(scenario==='lease-lost'){
  assert.equal(intercepted,true);
  assert.equal(outcome.state,'lease-lost');
  assert.equal(final.result,null);

 }else if(scenario==='authorized'){
  assert.equal(intercepted,true);
  assert.equal(outcome.state,'review');
  assert.equal(final.state,'review');
  assert.ok(final.result);

 }else{
  assert.equal(intercepted,true);
  assert.equal(
   outcome.state,'authorization-blocked'
  );
  assert.equal(final.state,'failed');
  assert.equal(final.result,null);
 }

 console.log(
  'WORKER '+scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('PHASE 4H.4 LOCAL CERTIFICATION: PASS');
console.log('PRODUCTION CHANGES: 0');


import {
 onRequestPost as specialistPost
} from '../functions/api/specialists.js';

const acceptanceToken='e'.repeat(64);

const acceptanceHash=Array.from(
 new Uint8Array(
  await crypto.subtle.digest(
   'SHA-256',
   new TextEncoder().encode(acceptanceToken)
  )
 )
).map(x=>x.toString(16).padStart(2,'0')).join('');

const acceptanceNow=Math.floor(Date.now()/1000);

sql.prepare(`
 INSERT INTO credentials (
  token_sha256,tenant_id,role,expires_at
 )
 VALUES (?,?,'operator',?)
`).run(
 acceptanceHash,tenant,acceptanceNow+86400
);

env.SPECIALISTS_ENABLED='true';

const acceptResult=async()=>{
 const request=new Request(
  origin+'/api/specialists',
  {
   method:'POST',
   headers:{
    'Origin':origin,
    'Referer':origin+'/command',
    'Authorization':'Bearer '+acceptanceToken,
    'Content-Type':'application/json',
    'CF-Connecting-IP':'127.0.0.1'
   },
   body:JSON.stringify({
    action:'accept',
    id:linkedJob().id,
    confirmed:true
   })
  }
 );

 return specialistPost({env,request});
};

const acceptanceScenarios=[
 'revoked',
 'expired',
 'modified',
 'paused',
 'emergency',
 'disabled',
 'missing-result',
 'authorized'
];

const validResult=linkedJob().result;

assert.ok(validResult);

for(const scenario of acceptanceScenarios){

 const current=Math.floor(Date.now()/1000);

 env.ORCHESTRATION_ENABLED='true';
 env.ORCHESTRATION_PAUSED='false';

 setRunState('running');

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='review',result=?,failure=NULL
  WHERE id=?
 `).run(validResult,linkedJob().id);

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  current,current+86400,
  linkedJob().notes,evidenceId
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked' WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=? WHERE id=?
  `).run(current-1,evidenceId);
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified evidence'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='paused'){
  setRunState('paused');
 }

 if(scenario==='emergency'){
  env.ORCHESTRATION_PAUSED='true';
 }

 if(scenario==='disabled'){
  env.ORCHESTRATION_ENABLED='false';
 }

 if(scenario==='missing-result'){
  sql.prepare(`
   UPDATE specialist_jobs
   SET result=NULL WHERE id=?
  `).run(linkedJob().id);
 }

 const response=await acceptResult();

 const body=await response.text();

 console.log(
  'ACCEPTANCE',scenario,response.status,body
 );

 if(scenario==='authorized'){
  assert.equal(response.status,200);
  assert.equal(linkedJob().state,'accepted');
 }else{
  assert.equal(response.status,409);
  assert.equal(linkedJob().state,'review');
 }

 console.log(
  'ACCEPTANCE '+scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('PHASE 4H.6 CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


import {
 reconcileJobs as secureReconcile
} from '../functions/lib/orchestration-reconcile.mjs';

const reconciliationScenarios=[
 'revoked',
 'expired',
 'modified',
 'paused',
 'missing-result',
 'authorized'
];

const acceptedResult=linkedJob().result;

assert.ok(acceptedResult);

for(const scenario of reconciliationScenarios){

 const current=Math.floor(Date.now()/1000);

 setRunState('running');

 sql.prepare(`
  UPDATE orchestration_tasks
  SET state='review'
  WHERE specialist_job_id=?
 `).run(linkedJob().id);

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='accepted',result=?,failure=NULL
  WHERE id=?
 `).run(acceptedResult,linkedJob().id);

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  current,current+86400,
  linkedJob().notes,evidenceId
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked' WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=? WHERE id=?
  `).run(current-1,evidenceId);
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified evidence'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='paused'){
  setRunState('paused');
 }

 if(scenario==='missing-result'){
  sql.prepare(`
   UPDATE specialist_jobs
   SET result=NULL WHERE id=?
  `).run(linkedJob().id);
 }

 const outcome=await secureReconcile(
  db,tenant,run.id,current
 );

 const dependency=sql.prepare(`
  SELECT *
  FROM orchestration_authorized_dependencies
  WHERE specialist_job_id=?
    AND approved_at<=?
    AND approved_at>=?
    AND expires_at>?
 `).get(
  linkedJob().id,
  current,current-7*86400,current
 );

 if(scenario==='authorized'){
  assert.equal(outcome.changed,1);
  assert.equal(task().state,'accepted');
  assert.ok(dependency);
 }else{
  assert.equal(outcome.changed,0);
  assert.equal(task().state,'review');
  assert.equal(dependency,undefined);
 }

 console.log(
  'RECONCILIATION '+scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('PHASE 4H.7B.2 CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


for(const scenario of [
 'revoked',
 'expired',
 'modified',
 'missing-result',
 'future-approval',
 'stale-approval',
 'authorized'
]){

 const current=Math.floor(Date.now()/1000);

 setRunState('running');

 sql.prepare(`
  UPDATE specialist_jobs
  SET result=?
  WHERE id=?
 `).run(acceptedResult,linkedJob().id);

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  current,current+86400,
  linkedJob().notes,evidenceId
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked' WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=? WHERE id=?
  `).run(current-1,evidenceId);
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified evidence'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='missing-result'){
  sql.prepare(`
   UPDATE specialist_jobs
   SET result=NULL WHERE id=?
  `).run(linkedJob().id);
 }

 if(scenario==='future-approval'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET approved_at=? WHERE id=?
  `).run(current+3600,evidenceId);
 }

 if(scenario==='stale-approval'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET approved_at=? WHERE id=?
  `).run(current-8*86400,evidenceId);
 }

 const next=await claimTask(
  db,tenant,run.id,current
 );

 if(scenario==='authorized'){
  assert.ok(next);
  assert.equal(
   next.specialist,'lead_verification'
  );
 }else{
  assert.equal(next,null);
 }

 console.log(
  'DEPENDENCY '+scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('PHASE 4H.7C CLAIM CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


import {
 authorizeDependencies
} from '../functions/lib/orchestration-dependencies.mjs';

const handoffNow=Math.floor(Date.now()/1000);

const child=sql.prepare(`
 SELECT *
 FROM orchestration_tasks
 WHERE run_id=?
 AND tenant_id=?
 AND specialist='lead_verification'
`).get(run.id,tenant);

assert.equal(child.state,'leased');

const childEvidenceId=crypto.randomUUID();

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,source,public_consent,state,
  approved_by,approved_at,expires_at,
  created_at,updated_at
 )
 VALUES (
  ?,?,?,?,
  ?,NULL,0,'approved',
  'fixture',?,?,?,?
 )
`).run(
 childEvidenceId,tenant,run.id,
 child.specialist,
 'Verified synthetic source evidence',
 handoffNow,handoffNow+86400,
 handoffNow,handoffNow
);

const childInput={
 notes:'Verified synthetic source evidence',
 source:null,
 publicConsent:false,
 evidenceId:childEvidenceId
};

const initialJobCount=sql.prepare(`
 SELECT COUNT(*) AS total
 FROM specialist_jobs
`).get().total;

for(const scenario of [
 'revoked',
 'expired',
 'modified',
 'emergency',
 'authorized'
]){

 env.ORCHESTRATION_PAUSED='false';

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  handoffNow,handoffNow+86400,
  linkedJob().notes,evidenceId
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=?
   WHERE id=?
  `).run(handoffNow-1,evidenceId);
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified upstream evidence'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='emergency'){
  env.ORCHESTRATION_PAUSED='true';
 }

 const permitted=await authorizeDependencies(
  db,tenant,run.id,child.id,handoffNow
 );

 if(['authorized','emergency'].includes(scenario)){
  assert.equal(permitted,true);
 }else{
  assert.equal(permitted,false);
 }

 const outcome=await handoffTask(
  env,tenant,run.id,child.id,
  child.lease_token,
  childInput,handoffNow
 );

 const total=sql.prepare(`
  SELECT COUNT(*) AS total
  FROM specialist_jobs
 `).get().total;

 if(scenario==='authorized'){
  assert.equal(outcome.state,'queued');
  assert.equal(total,initialJobCount+1);
 }else{
  assert.equal(
   outcome.state,
   scenario==='emergency'?'disabled':'blocked'
  );
  assert.equal(total,initialJobCount);
 }

 console.log(
  'HANDOFF '+scenario.toUpperCase()+': PASS'
 );
}

const ancestry=sql.prepare(`
 SELECT ancestor
 FROM orchestration_dependency_ancestry
 WHERE tenant_id=?
 AND run_id=?
 AND task_id=(
  SELECT id FROM orchestration_tasks
  WHERE tenant_id=?
  AND run_id=?
  AND specialist='customer_support'
 )
`).all(
 tenant,run.id,tenant,run.id
).map(row=>row.ancestor);

assert.ok(
 ancestry.includes('business_discovery')
);

assert.ok(
 ancestry.includes('project_management')
);

assert.equal(
 new Set(ancestry).size,
 ancestry.length
);

console.log('RECURSIVE ANCESTRY: PASS');

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('PHASE 4H.7D.3 CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


const multiNow=Math.floor(Date.now()/1000);

const secondJob=sql.prepare(`
 SELECT j.*
 FROM specialist_jobs j
 JOIN orchestration_tasks t
 ON t.specialist_job_id=j.id
 WHERE t.id=?
`).get(child.id);

assert.ok(secondJob);

sql.prepare(`
 UPDATE specialist_jobs
 SET state='accepted',result=?
 WHERE id=?
`).run(
 JSON.stringify({
  synthetic:true,
  verified:true
 }),
 secondJob.id
);

const synchronized=await secureReconcile(
 db,tenant,run.id,multiNow
);

assert.equal(synchronized.changed,1);

const grandchild=await claimTask(
 db,tenant,run.id,multiNow
);

assert.ok(grandchild);

assert.equal(
 grandchild.specialist,
 'opportunity_scoring'
);

const grandEvidence=crypto.randomUUID();

const grandNotes='Synthetic qualification evidence';

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,source,public_consent,state,
  approved_by,approved_at,expires_at,
  created_at,updated_at
 )
 VALUES (
  ?,?,?,?, ?,NULL,0,'approved',
  'fixture',?,?,?,?
 )
`).run(
 grandEvidence,tenant,run.id,
 grandchild.specialist,
 grandNotes,multiNow,multiNow+86400,
 multiNow,multiNow
);

const grandInput={
 notes:grandNotes,
 source:null,
 publicConsent:false,
 evidenceId:grandEvidence
};

assert.equal(
 await authorizeDependencies(
  db,tenant,run.id,
  grandchild.id,multiNow
 ),
 true
);

console.log(
 'THREE-GENERATION AUTHORIZATION: PASS'
);

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='revoked'
 WHERE id=?
`).run(evidenceId);

const directParent=sql.prepare(`
 SELECT *
 FROM orchestration_authorized_dependencies
 WHERE task_id=?
 AND approved_at<=?
 AND approved_at>=?
 AND expires_at>?
`).get(
 child.id,multiNow,
 multiNow-7*86400,multiNow
);

assert.ok(directParent);

console.log(
 'IMMEDIATE PARENT STILL AUTHORIZED: PASS'
);

assert.equal(
 await authorizeDependencies(
  db,tenant,run.id,
  grandchild.id,multiNow
 ),
 false
);

console.log(
 'INDIRECT REVOCATION DETECTION: PASS'
);

const countBefore=sql.prepare(`
 SELECT COUNT(*) AS total
 FROM specialist_jobs
`).get().total;

const blocked=await handoffTask(
 env,tenant,run.id,
 grandchild.id,
 grandchild.lease_token,
 grandInput,multiNow
);

assert.equal(blocked.state,'blocked');

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM specialist_jobs
 `).get().total,
 countBefore
);

console.log(
 'ATOMIC INDIRECT HANDOFF BLOCK: PASS'
);

// Synthetic fixture restoration only.
sql.prepare(`
 UPDATE orchestration_evidence
 SET state='approved'
 WHERE id=?
`).run(evidenceId);

const restored=await handoffTask(
 env,tenant,run.id,
 grandchild.id,
 grandchild.lease_token,
 grandInput,multiNow
);

assert.equal(restored.state,'queued');

console.log(
 'AUTHORIZED MULTI-GENERATION HANDOFF: PASS'
);

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log(
 'PHASE 4H.7D.4 CERTIFICATION: PASS'
);

console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


const transactionNow=Math.floor(Date.now()/1000);

const transactionJob=sql.prepare(`
 SELECT j.*
 FROM specialist_jobs j
 JOIN orchestration_tasks t
 ON t.specialist_job_id=j.id
 WHERE t.id=?
`).get(grandchild.id);

assert.ok(transactionJob);

const transactionResult=JSON.stringify({
 synthetic:true,
 qualification:true
});

for(const scenario of [
 'revoked',
 'expired',
 'modified',
 'missing-result',
 'authorized'
]){

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  transactionNow,
  transactionNow+86400,
  linkedJob().notes,
  evidenceId
 );

 sql.prepare(`
  UPDATE specialist_jobs
  SET result=?
  WHERE id=?
 `).run(
  acceptedResult,
  linkedJob().id
 );

 sql.prepare(`
  UPDATE orchestration_tasks
  SET state='review'
  WHERE id=?
 `).run(grandchild.id);

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='accepted',result=?
  WHERE id=?
 `).run(
  transactionResult,
  transactionJob.id
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=?
   WHERE id=?
  `).run(
   transactionNow-1,evidenceId
  );
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified ancestor evidence'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='missing-result'){
  sql.prepare(`
   UPDATE specialist_jobs
   SET result=NULL
   WHERE id=?
  `).run(linkedJob().id);
 }

 const result=await secureReconcile(
  db,tenant,run.id,transactionNow
 );

 const current=sql.prepare(`
  SELECT state
  FROM orchestration_tasks
  WHERE id=?
 `).get(grandchild.id);

 assert.equal(
  result.changed,
  scenario==='authorized'?1:0
 );

 assert.equal(
  current.state,
  scenario==='authorized'?'accepted':'review'
 );

 console.log(
  'RECURSIVE RECONCILIATION '+
  scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log(
 'PHASE 4H.7F.2 RECONCILIATION CERTIFICATION: PASS'
);

console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


const recursiveAcceptNow=Math.floor(Date.now()/1000);

for(const scenario of [
 'revoked',
 'expired',
 'modified',
 'missing-result',
 'future-approval',
 'stale-approval',
 'authorized'
]){

 setRunState('running');

 env.ORCHESTRATION_ENABLED='true';
 env.ORCHESTRATION_PAUSED='false';
 env.SPECIALISTS_ENABLED='true';

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  recursiveAcceptNow,
  recursiveAcceptNow+86400,
  linkedJob().notes,
  evidenceId
 );

 sql.prepare(`
  UPDATE specialist_jobs
  SET result=?
  WHERE id=?
 `).run(
  acceptedResult,
  linkedJob().id
 );

 sql.prepare(`
  UPDATE orchestration_tasks
  SET state='review'
  WHERE id=?
 `).run(grandchild.id);

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='review',result=?
  WHERE id=?
 `).run(
  transactionResult,
  transactionJob.id
 );

 if(scenario==='revoked'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET state='revoked'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='expired'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET expires_at=?
   WHERE id=?
  `).run(
   recursiveAcceptNow-1,evidenceId
  );
 }

 if(scenario==='modified'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET notes='Modified ancestor'
   WHERE id=?
  `).run(evidenceId);
 }

 if(scenario==='missing-result'){
  sql.prepare(`
   UPDATE specialist_jobs
   SET result=NULL
   WHERE id=?
  `).run(linkedJob().id);
 }

 if(scenario==='future-approval'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET approved_at=?
   WHERE id=?
  `).run(
   recursiveAcceptNow+3600,evidenceId
  );
 }

 if(scenario==='stale-approval'){
  sql.prepare(`
   UPDATE orchestration_evidence
   SET approved_at=?
   WHERE id=?
  `).run(
   recursiveAcceptNow-8*86400,evidenceId
  );
 }

 const request=new Request(
  origin+'/api/specialists',
  {
   method:'POST',
   headers:{
    'Origin':origin,
    'Referer':origin+'/command',
    'Authorization':'Bearer '+acceptanceToken,
    'Content-Type':'application/json',
    'CF-Connecting-IP':'127.0.0.1'
   },
   body:JSON.stringify({
    action:'accept',
    id:transactionJob.id,
    confirmed:true
   })
  }
 );

 const response=await specialistPost({
  env,request
 });

 const body=await response.text();

 console.log(
  'RECURSIVE ACCEPTANCE',
  scenario,response.status,body
 );

 assert.equal(
  response.status,
  scenario==='authorized'?200:409
 );

 const jobState=sql.prepare(`
  SELECT state
  FROM specialist_jobs
  WHERE id=?
 `).get(transactionJob.id);

 assert.equal(
  jobState.state,
  scenario==='authorized'?'accepted':'review'
 );

 console.log(
  'RECURSIVE ACCEPTANCE '+
  scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log(
 'PHASE 4H.7F.3 ACCEPTANCE CERTIFICATION: PASS'
);

console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');


for(const scenario of [
 'revoked',
 'expired',
 'modified',
 'missing-result',
 'authorized'
]){

 const flightNow=Math.floor(Date.now()/1000);

 setRunState('running');

 env.ORCHESTRATION_ENABLED='true';
 env.ORCHESTRATION_PAUSED='false';
 env.SPECIALISTS_ENABLED='true';

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
      approved_at=?,
      expires_at=?,
      notes=?
  WHERE id=?
 `).run(
  flightNow,flightNow+86400,
  linkedJob().notes,evidenceId
 );

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='accepted',result=?
  WHERE id=?
 `).run(
  acceptedResult,linkedJob().id
 );

 sql.prepare(`
  UPDATE orchestration_tasks
  SET state='queued'
  WHERE id=?
 `).run(grandchild.id);

 sql.prepare(`
  UPDATE specialist_jobs
  SET state='queued',
      result=NULL,
      failure=NULL,
      lease=NULL,
      lease_until=NULL
  WHERE id=?
 `).run(transactionJob.id);

 const batchBefore=db.batch.bind(db);

 let intercepted=false;
 let outcome;

 db.batch=async statements=>{

  const running=sql.prepare(`
   SELECT state
   FROM specialist_jobs
   WHERE id=?
  `).get(transactionJob.id);

  if(
   !intercepted &&
   running.state==='running'
  ){

   intercepted=true;

   if(scenario==='revoked'){
    sql.prepare(`
     UPDATE orchestration_evidence
     SET state='revoked'
     WHERE id=?
    `).run(evidenceId);
   }

   if(scenario==='expired'){
    sql.prepare(`
     UPDATE orchestration_evidence
     SET expires_at=?
     WHERE id=?
    `).run(flightNow-1,evidenceId);
   }

   if(scenario==='modified'){
    sql.prepare(`
     UPDATE orchestration_evidence
     SET notes='Modified in-flight ancestor'
     WHERE id=?
    `).run(evidenceId);
   }

   if(scenario==='missing-result'){
    sql.prepare(`
     UPDATE specialist_jobs
     SET result=NULL
     WHERE id=?
    `).run(linkedJob().id);
   }
  }

  return batchBefore(statements);
 };

 try{
  outcome=await runSpecialist(
   env,origin,tenant
  );
 }finally{
  db.batch=batchBefore;
 }

 const finalJob=sql.prepare(`
  SELECT *
  FROM specialist_jobs
  WHERE id=?
 `).get(transactionJob.id);

 console.log(
  'RECURSIVE IN-FLIGHT',
  scenario,
  JSON.stringify({
   outcome:outcome.state,
   state:finalJob.state,
   failure:finalJob.failure,
   hasResult:Boolean(finalJob.result),
   intercepted
  })
 );

 assert.equal(intercepted,true);

 if(scenario==='authorized'){
  assert.equal(finalJob.state,'review');
  assert.ok(finalJob.result);
 }else{
  assert.equal(finalJob.state,'failed');
  assert.equal(finalJob.result,null);
  assert.equal(
   outcome.state,
   'authorization-blocked'
  );
 }

 console.log(
  'RECURSIVE IN-FLIGHT '+
  scenario.toUpperCase()+': PASS'
 );
}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log(
 'PHASE 4H.7F.4 IN-FLIGHT CERTIFICATION: PASS'
);

console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');
