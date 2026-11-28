import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  readFileSync,readdirSync
} from 'node:fs';

import {
  authorizeSpecialistExecution
} from '../functions/lib/orchestration-worker-guard.mjs';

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
          }
        };
      }
    };
  }
};

const now = Math.floor(Date.now()/1000);

const env = {
  STUDIO_DB:db,
  ORCHESTRATION_ENABLED:'true'
};

const job = {
  id:'job1',
  tenant_id:'tenant1',
  workflow_id:'workflow1',
  specialist:'copywriting',
  notes:'Draft public website content',
  source:null
};

const check = (e=env,j=job) =>
  authorizeSpecialistExecution(e,j,now);

assert.equal(await check(),true);

console.log('LEGACY JOB COMPATIBILITY: PASS');

sql.prepare(`
  INSERT INTO orchestration_runs (
    id,tenant_id,candidate_id,
    workflow_id,idempotency_key,
    state,created_at,updated_at
  ) VALUES (
    ?,?,?,?,?,'running',?,?
  )
`).run(
  'run1','tenant1','candidate1',
  'workflow1','test-key1',now,now
);

sql.prepare(`
  INSERT INTO orchestration_tasks (
    id,tenant_id,run_id,specialist,
    module,mode,dependencies_json,
    state,specialist_job_id,
    created_at,updated_at
  ) VALUES (
    ?,?,?,?,?,?,?,
    'queued',?,?,?
  )
`).run(
  'task1','tenant1','run1',
  'copywriting','social','groq',
  '[]','job1',now,now
);

assert.equal(await check(),false);

console.log('MISSING APPROVAL BLOCKED: PASS');

sql.prepare(`
  INSERT INTO orchestration_evidence (
    id,tenant_id,run_id,specialist,
    notes,public_consent,state,
    approved_by,approved_at,
    expires_at,created_at,updated_at
  ) VALUES (
    ?,?,?,?,?,1,'approved',?,?,?,?,?
  )
`).run(
  'evidence1','tenant1','run1',
  'copywriting',job.notes,
  'synthetic-operator',now,
  now+86400,now,now
);

assert.equal(await check(),true);

console.log('VALID APPROVAL: PASS');

assert.equal(await check({
  ...env,ORCHESTRATION_PAUSED:'true'
}),false);

assert.equal(await check({
  ...env,ORCHESTRATION_ENABLED:'false'
}),false);

console.log('EMERGENCY STOP: PASS');

assert.equal(await check(env,{
  ...job,tenant_id:'tenant2'
}),false);

assert.equal(await check(env,{
  ...job,workflow_id:'workflow2'
}),false);

assert.equal(await check(env,{
  ...job,notes:'Modified instructions'
}),false);

console.log('TENANT AND WORKFLOW GUARDS: PASS');
console.log('CONTENT INTEGRITY: PASS');

sql.exec(`
  UPDATE orchestration_evidence
  SET state='revoked'
`);

assert.equal(await check(),false);

console.log('QUEUED JOB REVOCATION: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',expires_at=?
`).run(now-1);

assert.equal(await check(),false);

console.log('EXPIRED APPROVAL BLOCKED: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET expires_at=?,public_consent=0
`).run(now+86400);

assert.equal(await check(),false);

console.log('WITHDRAWN CONSENT BLOCKED: PASS');

sql.exec(`
  UPDATE orchestration_evidence
  SET public_consent=1
`);

sql.exec(`
  UPDATE orchestration_runs
  SET state='paused'
`);

assert.equal(await check(),false);

console.log('PAUSED WORKFLOW BLOCKED: PASS');

sql.close();

console.log('WORKER GUARD TESTS: PASS');
console.log('LIVE PROVIDER CALLS: 0');
