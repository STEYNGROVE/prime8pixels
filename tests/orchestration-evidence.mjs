import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';

import {
  resolveApprovedEvidence,
  EVIDENCE_MAX_AGE
} from '../functions/lib/orchestration-evidence.mjs';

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

sql.prepare(`
  INSERT INTO orchestration_tasks (
    id,tenant_id,run_id,specialist,
    module,mode,dependencies_json,
    created_at,updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?)
`).run(
  'task1','tenant1','run1',
  'copywriting','social','groq',
  '[]',now,now
);

const run = {
  id:'run1',
  tenant_id:'tenant1'
};

const task = {
  id:'task1',
  specialist:'copywriting'
};

const resolve = () =>
  resolveApprovedEvidence(db,run,task,now);

assert.equal(await resolve(),null);

console.log('MISSING EVIDENCE BLOCKED: PASS');

sql.prepare(`
  INSERT INTO orchestration_evidence (
    id,tenant_id,run_id,specialist,
    notes,public_consent,expires_at,
    created_at,updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?)
`).run(
  'evidence1','tenant1','run1',
  'copywriting',
  'Draft website content using public facts',
  1,now+86400,now,now
);

assert.equal(await resolve(),null);

console.log('UNAPPROVED EVIDENCE BLOCKED: PASS');

assert.throws(()=>sql.exec(`
  UPDATE orchestration_evidence
  SET state='approved'
`));

sql.prepare(`
  UPDATE orchestration_evidence
  SET state='approved',
    approved_by='synthetic-operator',
    approved_at=?
`).run(now);

const approved = await resolve();

assert.ok(approved);
assert.equal(approved.publicConsent,true);
assert.equal(approved.evidenceId,'evidence1');

console.log('APPROVAL RECORD REQUIRED: PASS');
console.log('APPROVED EVIDENCE RESOLUTION: PASS');

assert.equal(
  await resolveApprovedEvidence(
    db,{...run,tenant_id:'tenant2'},
    task,now
  ),null
);

assert.equal(
  await resolveApprovedEvidence(
    db,run,{...task,id:'wrong-task'},now
  ),null
);

console.log('TENANT AND TASK ISOLATION: PASS');

sql.exec(`
  UPDATE orchestration_evidence
  SET public_consent=0
`);

assert.equal(await resolve(),null);

console.log('GROQ CONSENT REQUIRED: PASS');

sql.exec(`
  UPDATE orchestration_evidence
  SET public_consent=1
`);

sql.prepare(`
  UPDATE orchestration_evidence
  SET approved_at=?
`).run(now-EVIDENCE_MAX_AGE-1);

assert.equal(await resolve(),null);

console.log('STALE APPROVAL BLOCKED: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET approved_at=?,expires_at=?
`).run(now,now-1);

assert.equal(await resolve(),null);

console.log('EXPIRED EVIDENCE BLOCKED: PASS');

sql.prepare(`
  UPDATE orchestration_evidence
  SET expires_at=?,state='revoked'
`).run(now+86400);

assert.equal(await resolve(),null);

console.log('REVOKED EVIDENCE BLOCKED: PASS');

sql.exec(`
  UPDATE orchestration_evidence
  SET state='approved'
`);

sql.exec(`
  UPDATE orchestration_runs
  SET state='paused'
`);

assert.equal(await resolve(),null);

console.log('PAUSED WORKFLOW BLOCKED: PASS');

sql.close();

console.log('EVIDENCE INTEGRATION TESTS: PASS');
