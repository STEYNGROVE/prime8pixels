import { specialists as fixtureSpecialists } from '../functions/lib/specialist-catalog.mjs';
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
  JSON.stringify([
       'brand_development',
       'website_architecture'
     ]),now,now
);



// Ensure synthetic parent records exist.
function ensureFixtureParent(table,id,overrides={}){

 const existing=sql.prepare(
  `SELECT id FROM ${table} WHERE id=?`
 ).get(id);

 if(existing) return;

 const columns=sql.prepare(
  `PRAGMA table_info(${table})`
 ).all();

 const names=[];
 const values=[];

 for(const column of columns){

  const name=column.name;

  if(name==='id'){
   names.push(name);
   values.push(id);
   continue;
  }

  if(Object.hasOwn(overrides,name)){
   names.push(name);
   values.push(overrides[name]);
   continue;
  }

  if(column.notnull && column.dflt_value===null){

   names.push(name);

   values.push(
    /INT|REAL|NUM/i.test(column.type)
     ? now
     : id
   );
  }
 }

 const placeholders=names.map(()=>'?').join(',');

 sql.prepare(
  `INSERT INTO ${table}
   (${names.join(',')})
   VALUES (${placeholders})`
 ).run(...values);

 console.log(
  'SYNTHETIC PARENT CREATED:',table
 );
}

ensureFixtureParent(
 'tenants',
 'tenant1'
);

ensureFixtureParent(
 'delivery_workflows',
 'workflow1',
 {
  tenant_id:'tenant1',
  title:'Synthetic canonical workflow',
  source:'https://example.com/',
  stage:'qualified',
  version:1,
  score:75,
  visible:0,
  updated_at:now
 }
);

// Complete canonical synthetic workflow.
const canonicalNames=sql.prepare(`
 SELECT specialist
 FROM orchestration_canonical_specialists
 ORDER BY specialist
`).all();

const canonicalParents=sql.prepare(`
 SELECT dependency
 FROM orchestration_canonical_edges
 WHERE specialist=?
 ORDER BY dependency
`);

const copyAncestors=new Set(
 sql.prepare(`
  SELECT ancestor
  FROM orchestration_canonical_ancestry
  WHERE specialist='copywriting'
 `).all().map(x=>x.ancestor)
);

for(const entry of canonicalNames){

 const name=entry.specialist;
 const [fixtureModule,fixtureMode]=
  fixtureSpecialists[name];

 if(name==='copywriting') continue;

 const parents=canonicalParents.all(name)
  .map(x=>x.dependency);

 const taskId='fixture-task-'+name;
 const jobId='fixture-job-'+name;

 const accepted=copyAncestors.has(name);

 if(accepted){

  sql.prepare(`
   INSERT INTO specialist_jobs (
    id,tenant_id,workflow_id,
    specialist,module,state,
    language,notes,result,
    created_at,updated_at
   ) VALUES (
    ?,?,?,?,?, 'accepted',
    'en',?,?,?,?
   )
  `).run(
   jobId,'tenant1','workflow1',
   name,fixtureModule,
   'Synthetic ancestor evidence',
   JSON.stringify({synthetic:true}),
   now,now
  );
 }

 sql.prepare(`
  INSERT INTO orchestration_tasks (
   id,tenant_id,run_id,specialist,
   module,mode,dependencies_json,
   state,specialist_job_id,
   created_at,updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
 `).run(
  taskId,'tenant1','run1',name,
  fixtureModule,fixtureMode,
  JSON.stringify(parents),
  accepted?'accepted':'pending',
  accepted?jobId:null,
  now,now
 );

 if(accepted){

  sql.prepare(`
   INSERT INTO orchestration_evidence (
    id,tenant_id,run_id,specialist,
    notes,public_consent,state,
    approved_by,approved_at,
    expires_at,created_at,updated_at
   ) VALUES (
    ?,?,?,?,?,1,'approved',
    ?,?,?,?,?
   )
  `).run(
   'fixture-evidence-'+name,
   'tenant1','run1',name,
   'Synthetic ancestor evidence',
   'synthetic-operator',
   now,now+86400,now,now
  );
 }
}

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM orchestration_tasks
  WHERE tenant_id='tenant1'
  AND run_id='run1'
 `).get().total,
 21
);

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM orchestration_graph_violations
  WHERE tenant_id='tenant1'
  AND run_id='run1'
 `).get().total,
 0
);

console.log('CANONICAL FIXTURE: 21/21 PASS');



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
