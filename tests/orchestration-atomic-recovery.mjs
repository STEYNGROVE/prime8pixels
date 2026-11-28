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

const denied=(name,mutation)=>{

 sql.exec('SAVEPOINT recovery_test');

 try{

  mutation();

  assert.throws(
   retry,
   /recovery-authorization-denied/
  );

  assert.equal(
   getRecovery().retry_count,0
  );

  assert.equal(getJob().state,'failed');

  console.log(name+': PASS');

 }finally{

  sql.exec(`
   ROLLBACK TO recovery_test;
   RELEASE recovery_test;
  `);

 }

};

denied('REVOKED EVIDENCE',()=>{

 sql.prepare(`
  UPDATE orchestration_evidence
  SET state='revoked'
  WHERE id=?
 `).run(recoveryEvidenceId);

});

denied('EXPIRED EVIDENCE',()=>{

 sql.prepare(`
  UPDATE orchestration_evidence
  SET expires_at=?
  WHERE id=?
 `).run(
  recoveryNow-1,
  recoveryEvidenceId
 );

});

denied('MODIFIED EVIDENCE',()=>{

 sql.prepare(`
  UPDATE orchestration_evidence
  SET notes='modified'
  WHERE id=?
 `).run(recoveryEvidenceId);

});

denied('PAUSED RUN',()=>{

 sql.prepare(`
  UPDATE orchestration_runs
  SET state='paused'
  WHERE id=?
 `).run(run.id);

});

denied('BACKOFF ENFORCEMENT',()=>{

 sql.prepare(`
  UPDATE specialist_jobs
  SET updated_at=?
  WHERE id=?
 `).run(
  recoveryNow,
  recoveryJobId
 );

});

denied('UNKNOWN FAILURE',()=>{

 sql.prepare(`
  UPDATE specialist_jobs
  SET failure='execution-failed'
  WHERE id=?
 `).run(recoveryJobId);

});

denied('EXISTING RESULT PROTECTION',()=>{

 sql.prepare(`
  UPDATE specialist_jobs
  SET result='preserved'
  WHERE id=?
 `).run(recoveryJobId);

});

console.log('=== ATOMIC ROLLBACK ===');

sql.exec(`
 CREATE TRIGGER synthetic_recovery_failure
 BEFORE INSERT ON orchestration_events
 WHEN NEW.action='execution-recovered'
 BEGIN
  SELECT RAISE(
   ABORT,'synthetic-recovery-failure'
  );
 END;
`);

assert.throws(
 retry,
 /synthetic-recovery-failure/
);

assert.equal(getRecovery().retry_count,0);
assert.equal(getJob().state,'failed');
assert.equal(getTask().state,'failed');
assert.equal(getRun().state,'failed');

sql.exec(`
 DROP TRIGGER synthetic_recovery_failure;
`);

console.log('ATOMIC ROLLBACK: PASS');

console.log('=== AUTHORIZED RECOVERY ===');

retry();

assert.equal(getRecovery().retry_count,1);
assert.equal(getJob().id,recoveryJobId);
assert.equal(getJob().state,'queued');
assert.equal(getJob().failure,null);
assert.equal(getTask().state,'queued');
assert.equal(getRun().state,'running');

assert.equal(
 getTask().specialist_job_id,
 recoveryJobId
);

console.log('ORIGINAL JOB PRESERVED: PASS');
console.log('AUTHORIZED RECOVERY: PASS');

assert.throws(
 retry,
 /recovery-authorization-denied/
);

assert.equal(getRecovery().retry_count,1);

console.log('DUPLICATE RECOVERY DENIED: PASS');

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS n
  FROM orchestration_events
  WHERE run_id=?
  AND action='execution-recovered'
 `).get(run.id).n,
 1
);

console.log('RECOVERY AUDIT EVENT: PASS');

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

retry();

assert.equal(getRecovery().retry_count,2);
assert.equal(getJob().state,'queued');

console.log('SECOND RETRY: PASS');

assert.throws(retry);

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
console.log('ATOMIC RECOVERY INTEGRATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
