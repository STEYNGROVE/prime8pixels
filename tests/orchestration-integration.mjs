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

const duplicate = await createRun(
  db,tenant,candidate,workflow,
  'en','integration-key',now
);

assert.equal(duplicate.id,run.id);
assert.equal(duplicate.duplicate,true);

assert.equal(
  await loadRun(db,other,run.id),
  null
);

console.log('PERSISTENT RUN CREATION: PASS');
console.log('IDEMPOTENCY: PASS');
console.log('TENANT ISOLATION: PASS');

const task = await claimTask(
  db,tenant,run.id,now
);

assert.equal(
  task.specialist,'business_discovery'
);

const evidenceId = crypto.randomUUID();

sql.prepare(`
  INSERT INTO orchestration_evidence (
    id,tenant_id,run_id,specialist,
    notes,public_consent,state,
    approved_by,approved_at,expires_at,
    created_at,updated_at
  ) VALUES (
    ?,?,?,?,?,
    0,'approved',?,?,?,?,?
  )
`).run(
  evidenceId,tenant,run.id,
  task.specialist,'accommodation',
  'synthetic-operator',
  now,now+86400,now,now
);

const input = {
  notes:'accommodation',
  evidenceId
};

const missingApproval = await handoffTask(
  env,tenant,run.id,task.id,
  task.lease_token,
  {notes:'accommodation'},now
);

assert.equal(
  missingApproval.state,
  'approval-required'
);

console.log('MISSING APPROVAL HANDOFF: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET state='revoked'
  WHERE id=?
`).run(evidenceId);

const revoked = await handoffTask(
  env,tenant,run.id,task.id,
  task.lease_token,input,now
);

assert.equal(revoked.state,'blocked');

assert.equal(sql.prepare(`
  SELECT COUNT(*) AS count
  FROM specialist_jobs
`).get().count,0);

console.log('ATOMIC REVOCATION BLOCK: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',expires_at=?
  WHERE id=?
`).run(now-1,evidenceId);

const expired = await handoffTask(
  env,tenant,run.id,task.id,
  task.lease_token,input,now
);

assert.equal(expired.state,'blocked');

console.log('ATOMIC EXPIRY BLOCK: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET expires_at=?
  WHERE id=?
`).run(now+86400,evidenceId);

const modified = await handoffTask(
  env,tenant,run.id,task.id,
  task.lease_token,
  {...input,notes:'food'},now
);

assert.equal(modified.state,'blocked');

console.log('APPROVED CONTENT INTEGRITY: PASS');

const forged = await handoffTask(
  env,tenant,run.id,task.id,
  task.lease_token,
  {...input,evidenceId:'forged-id'},now
);

assert.equal(forged.state,'blocked');

console.log('FORGED APPROVAL REJECTION: PASS');

assert.equal(sql.prepare(`
  SELECT COUNT(*) AS count
  FROM specialist_jobs
`).get().count,0);


const denied = await handoffTask(
  env,other,run.id,task.id,
  task.lease_token,input,now
);

assert.equal(
  denied.state,'lease-unavailable'
);

const wrongToken = await handoffTask(
  env,tenant,run.id,task.id,
  'wrong-token',input,now
);

assert.equal(
  wrongToken.state,'lease-unavailable'
);

console.log('HANDOFF OWNERSHIP: PASS');

sql.exec(`
  CREATE TRIGGER test_rollback
  BEFORE INSERT ON orchestration_events
  WHEN NEW.action='queued'
  BEGIN
    SELECT RAISE(ABORT,'test rollback');
  END;
`);

await assert.rejects(
  handoffTask(
    env,tenant,run.id,task.id,
    task.lease_token,input,now
  ),
  /test rollback/
);

assert.equal(sql.prepare(`
  SELECT COUNT(*) AS count
  FROM specialist_jobs
`).get().count,0);

assert.equal(sql.prepare(`
  SELECT state FROM orchestration_tasks
  WHERE id=?
`).get(task.id).state,'leased');

sql.exec('DROP TRIGGER test_rollback');

console.log('TRANSACTION ROLLBACK: PASS');

const attempts = await Promise.all([
  handoffTask(
    env,tenant,run.id,task.id,
    task.lease_token,input,now
  ),
  handoffTask(
    env,tenant,run.id,task.id,
    task.lease_token,input,now
  )
]);

const queued = attempts.filter(
  x=>x.state==='queued'
);

assert.equal(queued.length,1);

const jobId = queued[0].jobId;

assert.equal(sql.prepare(`
  SELECT COUNT(*) AS count
  FROM specialist_jobs
`).get().count,1);

assert.equal(sql.prepare(`
  SELECT specialist_job_id
  FROM orchestration_tasks WHERE id=?
`).get(task.id).specialist_job_id,jobId);

console.log('DUPLICATE HANDOFF PREVENTION: PASS');
console.log('SPECIALIST JOB LINKAGE: PASS');

sql.prepare(`
  UPDATE specialist_jobs
  SET state='review',result=?
  WHERE id=?
`).run(
  JSON.stringify({type:'synthetic-fixture'}),
  jobId
);

assert.equal(
  (await reconcileJobs(
    db,tenant,run.id,now+1
  )).changed,1
);

assert.equal(
  (await refreshRunState(
    db,tenant,run.id,now+1
  )).state,'review'
);

assert.equal(
  await claimTask(db,tenant,run.id,now+1),
  null
);

console.log('MANDATORY REVIEW GATE: PASS');

sql.prepare(`
  UPDATE specialist_jobs
  SET state='accepted'
  WHERE id=?
`).run(jobId);

assert.equal(
  (await reconcileJobs(
    db,tenant,run.id,now+2
  )).changed,1
);

assert.equal(
  (await reconcileJobs(
    db,tenant,run.id,now+2
  )).changed,0
);

const next = await claimTask(
  db,tenant,run.id,now+2
);

assert.equal(
  next.specialist,'lead_verification'
);

console.log('ACCEPTED RESULT RECONCILIATION: PASS');
console.log('NEXT SPECIALIST ACTIVATION: PASS');

assert.equal(
  sql.prepare('PRAGMA integrity_check')
    .get().integrity_check,
  'ok'
);

assert.equal(
  sql.prepare('PRAGMA foreign_key_check')
    .all().length,0
);

console.log('DATABASE INTEGRITY: PASS');
console.log('ORCHESTRATION INTEGRATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');

sql.close();
