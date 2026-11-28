import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';

import { createPlan }
  from '../functions/lib/orchestration.mjs';

import {
  claimTask,
  renewLease,
  failLease,
  recoverExpired,
  retryDelay
} from '../functions/lib/orchestration-leases.mjs';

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
        return {
          async first() {
            return sql.prepare(query)
              .get(...args) ?? null;
          },
          async all() {
            return {
              results:sql.prepare(query)
                .all(...args)
            };
          },
          async run() {
            const r = sql.prepare(query)
              .run(...args);

            return {
              meta:{changes:Number(r.changes)}
            };
          }
        };
      }
    };
  }
};

const now = 1800000000;

sql.prepare(`
  INSERT INTO orchestration_runs (
    id,tenant_id,candidate_id,
    workflow_id,idempotency_key,
    created_at,updated_at
  ) VALUES (?,?,?,?,?,?,?)
`).run(
  'run1','tenant1','candidate1',
  'workflow1','test-key1',now,now
);

for (const task of createPlan()) {
  sql.prepare(`
    INSERT INTO orchestration_tasks (
      id,tenant_id,run_id,specialist,
      module,mode,dependencies_json,
      created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    task.specialist,'tenant1','run1',
    task.specialist,task.module,task.mode,
    JSON.stringify(task.dependencies),
    now,now
  );
}

assert.equal(
  await claimTask(db,'tenant2','run1',now),
  null
);

console.log('TENANT ISOLATION: PASS');

const claims = await Promise.all([
  claimTask(db,'tenant1','run1',now),
  claimTask(db,'tenant1','run1',now)
]);

const claimed = claims.filter(Boolean);

assert.equal(claimed.length,1);

const task = claimed[0];

assert.equal(task.specialist,'business_discovery');
assert.equal(task.attempts,1);

console.log('ATOMIC TASK CLAIM: PASS');

assert.equal(await renewLease(
  db,'tenant1',task.id,'wrong-token',now+1
),null);

assert.ok(await renewLease(
  db,'tenant1',task.id,
  task.lease_token,now+1
));

console.log('LEASE OWNERSHIP: PASS');

assert.equal(await failLease(
  db,'tenant2',task.id,
  task.lease_token,now+2
),null);

assert.equal(await failLease(
  db,'tenant1',task.id,
  'wrong-token',now+2
),null);

const failed = await failLease(
  db,'tenant1',task.id,
  task.lease_token,now+2
);

assert.equal(failed.state,'pending');

assert.equal(await claimTask(
  db,'tenant1','run1',now+3
),null);

console.log('RETRY BACKOFF: PASS');

const second = await claimTask(
  db,'tenant1','run1',now+62
);

assert.equal(second.attempts,2);

assert.equal(await renewLease(
  db,'tenant1',second.id,
  task.lease_token,now+63
),null);

console.log('STALE TOKEN REJECTION: PASS');

const recovery = await recoverExpired(
  db,'tenant1',now+363
);

assert.equal(recovery.recovered,1);

const third = await claimTask(
  db,'tenant1','run1',now+483
);

assert.equal(third.attempts,3);

const terminal = await failLease(
  db,'tenant1',third.id,
  third.lease_token,now+484
);

assert.equal(terminal.state,'failed');

assert.equal(await claimTask(
  db,'tenant1','run1',now+5000
),null);

assert.equal(retryDelay(1),60);
assert.equal(retryDelay(2),120);
assert.equal(retryDelay(3),240);

console.log('EXPIRED LEASE RECOVERY: PASS');
console.log('MAXIMUM ATTEMPTS: PASS');
console.log('DEPENDENCY FAILURE BLOCKING: PASS');
console.log('LEASE INTEGRATION TESTS: PASS');

sql.close();
