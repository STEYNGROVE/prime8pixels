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

import {
 maintainOrchestration
} from '../functions/lib/orchestration-maintenance.mjs';

import {
 runSpecialist
} from '../functions/lib/specialist-worker.mjs';

const cycleNow=Math.floor(Date.now()/1000);

const cycleEnv={
 ...env,
 STUDIO_DB:db,
 ORCHESTRATION_ENABLED:'true',
 ORCHESTRATION_SCHEDULED:'true',
 ORCHESTRATION_MAINTENANCE_ENABLED:'true',
 ORCHESTRATION_RECOVERY_ENABLED:'true',
 ORCHESTRATION_RECOVERY_SCHEDULED:'true',
 SPECIALISTS_ENABLED:'true',
 QUOTA_SECRET:'fixture-only'
};

const task=()=>sql.prepare(`
 SELECT *
 FROM orchestration_tasks
 WHERE run_id=?
 AND specialist='business_discovery'
`).get(run.id);

const jobCount=()=>sql.prepare(`
 SELECT COUNT(*) AS total
 FROM specialist_jobs
`).get().total;

const {prepareCertificationTask}=await import('../functions/lib/orchestration-certification.mjs');
const qa='qa-certification-local-fixture';
const qaCandidate=crypto.randomUUID(),qaWorkflow=crypto.randomUUID();
seedTenant(qa);
sql.prepare(`INSERT INTO delivery_workflows(id,tenant_id,title,source,stage,version,score,updated_at)
 VALUES (?,?,?,?,'qualified',1,75,?)`).run(qaWorkflow,qa,'Synthetic certification',source,cycleNow);
sql.prepare(`INSERT INTO commercial_candidates
 (id,tenant_id,source,town,category,title,provider,captured_at,website_listed,template,workflow_id,created_at)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(qaCandidate,qa,source,'Bethlehem','food','Synthetic certification',
 'fixture',cycleNow,0,'fixture',qaWorkflow,cycleNow);
const qaRun=await createRun(db,qa,qaCandidate,qaWorkflow,'en','manual-certification-fixture',cycleNow);
const qaEnv={...env,SPECIALIST_CERT_TENANT:qa,SPECIALIST_CERT_UNTIL:String(cycleNow+1000)};
assert.deepEqual(await prepareCertificationTask(qaEnv,tenant,qaRun.id,cycleNow),{state:'disabled'});
assert.deepEqual(await prepareCertificationTask({...qaEnv,ORCHESTRATION_PAUSED:'true'},qa,qaRun.id,cycleNow),{state:'disabled'});
assert.deepEqual(await prepareCertificationTask(qaEnv,qa,qaRun.id,cycleNow),{
 state:'pending-evidence',specialist:'business_discovery'
});
sql.prepare(`INSERT INTO orchestration_evidence
 (id,tenant_id,run_id,specialist,notes,public_consent,state,approved_by,approved_at,expires_at,created_at,updated_at)
 VALUES (?,?,?,'business_discovery','food',0,'approved','synthetic-operator',?,?,?,?)`)
 .run(crypto.randomUUID(),qa,qaRun.id,cycleNow,cycleNow+3600,cycleNow,cycleNow);
const qaQueued=await prepareCertificationTask(qaEnv,qa,qaRun.id,cycleNow);
assert.equal(qaQueued.state,'queued');
assert.equal(qaQueued.specialist,'business_discovery');
assert.deepEqual(await prepareCertificationTask(qaEnv,qa,qaRun.id,cycleNow),{state:'awaiting-review'});
assert.deepEqual(await prepareCertificationTask(qaEnv,qa,qaRun.id,cycleNow+1000),{state:'disabled'});
console.log('MANUAL CERTIFICATION WINDOW AND HUMAN REVIEW BOUNDARY: PASS');

const before=jobCount();

const disabled=await maintainOrchestration({
 ...cycleEnv,
 ORCHESTRATION_MAINTENANCE_ENABLED:'false'
});

assert.equal(disabled.state,'disabled');
assert.equal(jobCount(),before);

console.log('MASTER ACTIVATION GATE: PASS');

const unapproved=await maintainOrchestration(
 cycleEnv
);

assert.equal(unapproved.state,'completed');
assert.equal(jobCount(),before);

console.log('UNAPPROVED WORK BLOCKED: PASS');

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,source,public_consent,state,
  approved_by,approved_at,expires_at,
  created_at,updated_at
 )
 VALUES (
  ?,?,?,'business_discovery',
  'accommodation',NULL,0,'approved',
  'fixture',?,?,?,?
 )
`).run(
 crypto.randomUUID(),
 tenant,
 run.id,
 cycleNow,
 cycleNow+86400,
 cycleNow,
 cycleNow
);

const allocated=await maintainOrchestration(
 cycleEnv
);

assert.equal(allocated.state,'completed');
assert.equal(allocated.orchestration.queued,1);
assert.equal(task().state,'queued');
assert.equal(jobCount(),before+1);

const originalJob=task().specialist_job_id;

assert.ok(originalJob);

console.log('AUTONOMOUS ALLOCATION: PASS');

const repeated=await maintainOrchestration(
 cycleEnv
);

assert.equal(repeated.orchestration.queued,0);
assert.equal(jobCount(),before+1);

console.log('DUPLICATE ALLOCATION BLOCKED: PASS');

const paused=await maintainOrchestration({
 ...cycleEnv,
 ORCHESTRATION_PAUSED:'true'
});

assert.equal(paused.state,'disabled');

const pausedWorker=await runSpecialist(
 {
  ...cycleEnv,
  ORCHESTRATION_PAUSED:'true'
 },
 'https://prime8pixels.pages.dev',
 tenant
);

assert.equal(pausedWorker.state,'idle');
assert.equal(task().state,'queued');

console.log('EMERGENCY PAUSE: PASS');

const originalFetch=globalThis.fetch;

let networkCalls=0;

globalThis.fetch=async()=>{

 networkCalls++;

 throw new Error(
  'External network disabled in fixture'
 );

};

try{

 const worker=await runSpecialist(
  cycleEnv,
  'https://prime8pixels.pages.dev',
  tenant
 );

 assert.equal(worker.id,originalJob);

 const stored=sql.prepare(`
  SELECT *
  FROM specialist_jobs
  WHERE id=?
 `).get(originalJob);

 assert.ok(
  ['review','failed'].includes(stored.state)
 );

 console.log(
  'WORKER EXECUTION STATE:',
  stored.state
 );

 console.log(
  'WORKER FAILURE:',
  stored.failure??'none'
 );

 const reconciled=await maintainOrchestration(
  cycleEnv
 );

 assert.equal(
  reconciled.state,
  'completed'
 );

 assert.equal(
  task().state,
  stored.state
 );

 assert.equal(
  task().specialist_job_id,
  originalJob
 );

 assert.equal(jobCount(),before+1);

 assert.equal(
  reconciled.outboundEnabled,
  false
 );

 assert.equal(
  reconciled.financialTransactions,
  false
 );

 assert.equal(
  reconciled.automaticPublication,
  false
 );

 assert.equal(networkCalls,0);

 console.log('RESULT RECONCILIATION: PASS');
 console.log('ORIGINAL JOB PRESERVED: PASS');
 console.log('APPROVAL BOUNDARY: PASS');
 console.log('COMMERCIAL SAFETY: PASS');

}finally{

 globalThis.fetch=originalFetch;

}

assert.equal(
 sql.prepare(
  'PRAGMA integrity_check'
 ).get().integrity_check,
 'ok'
);

assert.equal(
 sql.prepare(
  'PRAGMA foreign_key_check'
 ).all().length,
 0
);

console.log('DATABASE INTEGRITY: PASS');
console.log('NETWORK CALLS:',networkCalls);
console.log('AUTONOMOUS CYCLE SMOKE TEST: PASS');
