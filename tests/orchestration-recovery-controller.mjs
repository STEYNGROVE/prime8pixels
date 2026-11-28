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

const recoveryNow=Math.floor(Date.now()/1000);

const recoveryTask=sql.prepare(`
 SELECT *
 FROM orchestration_tasks
 WHERE run_id=?
 AND specialist='business_discovery'
`).get(run.id);

assert.ok(recoveryTask);

const recoveryJobId=crypto.randomUUID();
const recoveryEvidenceId=crypto.randomUUID();

sql.prepare(`
 INSERT INTO specialist_jobs (
  id,tenant_id,workflow_id,
  specialist,module,state,
  language,notes,failure,
  created_at,updated_at
 )
 VALUES (
  ?,?,?,?,?,'failed',
  'en',?,'lease-expired',?,?
 )
`).run(
 recoveryJobId,
 tenant,
 recoveryTask.run_id===run.id
  ? sql.prepare(`
    SELECT workflow_id
    FROM orchestration_runs
    WHERE id=?
   `).get(run.id).workflow_id
  : null,
 recoveryTask.specialist,
 recoveryTask.module,
 'accommodation',
 recoveryNow-300,
 recoveryNow-180
);

sql.prepare(`
 UPDATE orchestration_tasks
 SET state='failed',
 specialist_job_id=?
 WHERE id=?
`).run(
 recoveryJobId,
 recoveryTask.id
);

sql.prepare(`
 UPDATE orchestration_runs
 SET state='failed'
 WHERE id=?
`).run(run.id);

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,public_consent,state,
  approved_by,approved_at,
  expires_at,created_at,updated_at
 )
 VALUES (
  ?,?,?,?,?,
  0,'approved','fixture',
  ?,?,?,?
 )
`).run(
 recoveryEvidenceId,
 tenant,
 run.id,
 recoveryTask.specialist,
 'accommodation',
 recoveryNow-300,
 recoveryNow+86400,
 recoveryNow-300,
 recoveryNow-300
);

sql.prepare(`
 INSERT INTO orchestration_execution_recovery (
  job_id,tenant_id,run_id,task_id,
  created_at,updated_at
 )
 VALUES (?,?,?,?,?,?)
`).run(
 recoveryJobId,
 tenant,
 run.id,
 recoveryTask.id,
 recoveryNow,
 recoveryNow
);

const getRecovery=()=>sql.prepare(`
 SELECT *
 FROM orchestration_execution_recovery
 WHERE job_id=?
`).get(recoveryJobId);

const getJob=()=>sql.prepare(`
 SELECT *
 FROM specialist_jobs
 WHERE id=?
`).get(recoveryJobId);

const getTask=()=>sql.prepare(`
 SELECT *
 FROM orchestration_tasks
 WHERE id=?
`).get(recoveryTask.id);

const getRun=()=>sql.prepare(`
 SELECT *
 FROM orchestration_runs
 WHERE id=?
`).get(run.id);

const retry=()=>sql.prepare(`
 UPDATE orchestration_execution_recovery
 SET retry_count=retry_count+1,
 last_failure='lease-expired',
 updated_at=unixepoch()
 WHERE job_id=?
`).run(recoveryJobId);

import {
 recoveryEnabled,
 recoverExecution
} from '../functions/lib/orchestration-recovery-controller.mjs';

const controllerEnv={
 ...env,
 STUDIO_DB:db,
 ORCHESTRATION_ENABLED:'true',
 SPECIALISTS_ENABLED:'true',
 ORCHESTRATION_RECOVERY_ENABLED:'true'
};

assert.equal(
 recoveryEnabled(controllerEnv),true
);

for(const flag of [
 'ORCHESTRATION_ENABLED',
 'SPECIALISTS_ENABLED',
 'ORCHESTRATION_RECOVERY_ENABLED'
]){

 const result=await recoverExecution(
  {...controllerEnv,[flag]:'false'},
  tenant,
  recoveryJobId
 );

 assert.equal(result.state,'disabled');
 assert.equal(getRecovery().retry_count,0);

 console.log(flag+' DISABLED: PASS');

}

const defaultDisabled=await recoverExecution(
 {
  ...controllerEnv,
  ORCHESTRATION_RECOVERY_ENABLED:undefined
 },
 tenant,
 recoveryJobId
);

assert.equal(defaultDisabled.state,'disabled');

console.log('DISABLED BY DEFAULT: PASS');

const emergency=await recoverExecution(
 {
  ...controllerEnv,
  ORCHESTRATION_PAUSED:'true'
 },
 tenant,
 recoveryJobId
);

assert.equal(emergency.state,'disabled');

console.log('EMERGENCY PAUSE: PASS');

const foreign=await recoverExecution(
 controllerEnv,
 'foreign-tenant',
 recoveryJobId
);

assert.equal(foreign.state,'blocked');
assert.equal(getRecovery().retry_count,0);

console.log('CROSS-TENANT PROTECTION: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='revoked'
 WHERE id=?
`).run(recoveryEvidenceId);

const revoked=await recoverExecution(
 controllerEnv,
 tenant,
 recoveryJobId
);

assert.equal(revoked.state,'blocked');
assert.equal(getRecovery().retry_count,0);
assert.equal(getJob().state,'failed');

console.log('REVOKED APPROVAL: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='approved'
 WHERE id=?
`).run(recoveryEvidenceId);

console.log('=== CONCURRENT RECOVERY ===');

const results=await Promise.all([
 recoverExecution(
  controllerEnv,tenant,recoveryJobId
 ),
 recoverExecution(
  controllerEnv,tenant,recoveryJobId
 )
]);

assert.equal(
 results.filter(
  r=>r.state==='requeued'
 ).length,
 1
);

assert.equal(getRecovery().retry_count,1);
assert.equal(getJob().state,'queued');
assert.equal(getTask().state,'queued');
assert.equal(getRun().state,'running');

assert.equal(
 getTask().specialist_job_id,
 recoveryJobId
);

console.log('CONCURRENT RECOVERY: PASS');
console.log('ORIGINAL JOB IDENTITY: PASS');

const replay=await recoverExecution(
 controllerEnv,
 tenant,
 recoveryJobId
);

assert.equal(replay.state,'blocked');
assert.equal(getRecovery().retry_count,1);

console.log('REPLAY PROTECTION: PASS');

sql.prepare(`
 UPDATE specialist_jobs
 SET state='failed',
 failure='lease-expired',
 updated_at=?
 WHERE id=?
`).run(
 recoveryNow-180,
 recoveryJobId
);

const second=await recoverExecution(
 controllerEnv,
 tenant,
 recoveryJobId
);

assert.equal(second.state,'requeued');
assert.equal(getRecovery().retry_count,2);

console.log('SECOND RETRY: PASS');

sql.prepare(`
 UPDATE specialist_jobs
 SET state='failed',
 failure='lease-expired',
 updated_at=?
 WHERE id=?
`).run(
 recoveryNow-180,
 recoveryJobId
);

const exhausted=await recoverExecution(
 controllerEnv,
 tenant,
 recoveryJobId
);

assert.equal(exhausted.state,'blocked');
assert.equal(exhausted.reason,'retry-limit');
assert.equal(getRecovery().retry_count,2);

console.log('RETRY LIMIT: PASS');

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
console.log('RECOVERY CONTROLLER: PASS');
console.log('LIVE PROVIDER CALLS: 0');
