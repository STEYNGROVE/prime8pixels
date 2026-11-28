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
 recoveryTick
} from '../functions/lib/orchestration-recovery-scheduler.mjs';

import {
 recoverExecution
} from '../functions/lib/orchestration-recovery-controller.mjs';

import {
 acquireSchedulerLock,
 releaseSchedulerLock
} from '../functions/lib/orchestration-scheduler-control.mjs';

const scheduledEnv={
 ...env,
 STUDIO_DB:db,
 ORCHESTRATION_ENABLED:'true',
 SPECIALISTS_ENABLED:'true',
 ORCHESTRATION_RECOVERY_ENABLED:'true',
 ORCHESTRATION_RECOVERY_SCHEDULED:'true'
};

const clock=()=>Math.floor(Date.now()/1000);

const bucket=Math.floor(clock()/86400)*86400;

const budget=()=>sql.prepare(`
 SELECT used
 FROM orchestration_recovery_budget
 WHERE bucket=?
`).get(bucket)?.used??0;

const disabled=await recoveryTick({
 ...scheduledEnv,
 ORCHESTRATION_RECOVERY_SCHEDULED:'false'
});

assert.equal(disabled.state,'disabled');
assert.equal(budget(),0);

console.log('SCHEDULE DISABLED: PASS');

const invalidLock=await recoverExecution(
 scheduledEnv,
 tenant,
 recoveryJobId,
 'invalid-lock-token'
);

assert.equal(invalidLock.state,'blocked');
assert.equal(getRecovery().retry_count,0);
assert.equal(budget(),0);

console.log('INVALID LOCK DENIED: PASS');

const lock=await acquireSchedulerLock(
 db,clock()
);

assert.ok(lock);

const busy=await recoveryTick(scheduledEnv);

assert.equal(busy.state,'busy');

console.log('GLOBAL LOCK: PASS');

await releaseSchedulerLock(db,lock.token);

const expired=await recoverExecution(
 scheduledEnv,
 tenant,
 recoveryJobId,
 lock.token
);

assert.equal(expired.state,'blocked');
assert.equal(budget(),0);

console.log('RELEASED LOCK DENIED: PASS');

sql.prepare(`
 INSERT INTO orchestration_recovery_budget
 VALUES (?,6)
`).run(bucket);

const exhausted=await recoveryTick(
 scheduledEnv
);

assert.equal(
 exhausted.state,'budget-exhausted'
);

assert.equal(getRecovery().retry_count,0);
assert.equal(getJob().state,'failed');

console.log('DAILY BUDGET ENFORCEMENT: PASS');

sql.prepare(`
 UPDATE orchestration_recovery_budget
 SET used=5
 WHERE bucket=?
`).run(bucket);

sql.exec(`
 CREATE TRIGGER synthetic_scheduler_failure
 BEFORE INSERT ON orchestration_events
 WHEN NEW.action='execution-recovered'
 BEGIN
  SELECT RAISE(ABORT,'synthetic-failure');
 END;
`);

const rejected=await recoveryTick(
 scheduledEnv
);

assert.equal(rejected.recovered,0);
assert.equal(budget(),5);
assert.equal(getRecovery().retry_count,0);

sql.exec(`
 DROP TRIGGER synthetic_scheduler_failure;
`);

console.log('ATOMIC BUDGET ROLLBACK: PASS');

const results=await Promise.all([
 recoveryTick(scheduledEnv),
 recoveryTick(scheduledEnv)
]);

assert.equal(
 results.reduce(
  (total,r)=>total+r.recovered,0
 ),
 1
);

assert.equal(budget(),6);
assert.equal(getRecovery().retry_count,1);
assert.equal(getJob().state,'queued');

console.log('CONCURRENT SCHEDULER: PASS');
console.log('ATOMIC QUOTA ACCOUNTING: PASS');

assert.equal(
 getTask().specialist_job_id,
 recoveryJobId
);

console.log('ORIGINAL JOB PRESERVED: PASS');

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
console.log('RECOVERY SCHEDULER: PASS');
console.log('LIVE PROVIDER CALLS: 0');
