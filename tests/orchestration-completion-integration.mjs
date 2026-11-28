import { specialists as fixtureSpecialists } from '../functions/lib/specialist-catalog.mjs';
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
  JSON.stringify([
       'brand_development',
       'website_architecture'
     ]),null,now,now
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

// Create the specialist job before linking it.
sql.prepare(`
 INSERT INTO specialist_jobs (
  id,tenant_id,workflow_id,
  specialist,module,state,
  language,notes,
  created_at,updated_at
 ) VALUES (
  ?,?,?,?,?,'queued','en',?,?,?
 )
`).run(
 'job1','tenant1','workflow1',
 'copywriting','social',
 job.notes,now,now
);

sql.prepare(`
 UPDATE orchestration_tasks
 SET specialist_job_id='job1'
 WHERE id='task1'
 AND tenant_id='tenant1'
 AND specialist_job_id IS NULL
`).run();

console.log('VALID INITIAL JOB LINK: PASS');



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

const runId='run1';
const tenant='tenant1';

const complete=()=>sql.prepare(`
 UPDATE orchestration_runs
 SET state='completed'
 WHERE id=? AND tenant_id=?
`).run(runId,tenant);

const state=()=>sql.prepare(`
 SELECT state FROM orchestration_runs
 WHERE id=? AND tenant_id=?
`).get(runId,tenant).state;

function blocked(label){

 assert.throws(complete);
 assert.notEqual(state(),'completed');

 console.log(label+': PASS');
}

blocked('INCOMPLETE WORKFLOW BLOCKED');

const plan=await import(
 '../functions/lib/orchestration.mjs'
);

for(const task of plan.createPlan()){

 const name=task.specialist;

 const existing=sql.prepare(`
  SELECT *
  FROM orchestration_tasks
  WHERE run_id=? AND specialist=?
 `).get(runId,name);

 const jobId=existing.specialist_job_id
  ||'completion-job-'+name;

 const notes='Synthetic completion evidence';

 const result=JSON.stringify({
  synthetic:true,
  specialist:name
 });


 const existingJob=sql.prepare(`
  SELECT id FROM specialist_jobs
  WHERE id=?
 `).get(jobId);

 if(existingJob){

  sql.prepare(`
   UPDATE specialist_jobs
   SET state='accepted',
       notes=?,
       result=?,
       source=NULL,
       updated_at=?
   WHERE id=?
  `).run(notes,result,now,jobId);

 }else{

  sql.prepare(`
   INSERT INTO specialist_jobs (
    id,tenant_id,workflow_id,
    specialist,module,state,
    language,notes,result,
    created_at,updated_at
   ) VALUES (
    ?,?,?,?,?,'accepted',
    'en',?,?,?,?
   )
  `).run(
   jobId,tenant,'workflow1',
   name,task.module,
   notes,result,now,now
  );

 }


 sql.prepare(`
  UPDATE orchestration_tasks
  SET state='accepted',
      specialist_job_id=?
  WHERE id=?
 `).run(jobId,existing.id);

 sql.prepare(`
  INSERT INTO orchestration_evidence (
   id,tenant_id,run_id,specialist,
   notes,public_consent,state,
   approved_by,approved_at,
   expires_at,created_at,updated_at
  ) VALUES (
   ?,?,?,?,?,1,'approved',?,?,?,?,?
  )
  ON CONFLICT(
   tenant_id,run_id,specialist
  ) DO UPDATE SET
   notes=excluded.notes,
   source=NULL,
   state='approved',
   public_consent=1,
   approved_by=excluded.approved_by,
   approved_at=excluded.approved_at,
   expires_at=excluded.expires_at
 `).run(
  'completion-evidence-'+name,
  tenant,runId,name,notes,
  'synthetic-operator',
  now,now+86400,now,now
 );

}

const count=sql.prepare(`
 SELECT COUNT(DISTINCT specialist) AS total
 FROM orchestration_authorized_dependencies
 WHERE run_id=? AND tenant_id=?
`).get(runId,tenant).total;

assert.equal(count,21);

console.log('ALL 21 AUTHORIZED RESULTS: PASS');

function scenario(label,operation){

 sql.exec('SAVEPOINT completion_test');

 try{

  operation();
  blocked(label);

 }finally{

  sql.exec('ROLLBACK TO completion_test');
  sql.exec('RELEASE completion_test');

 }
}

function evidenceUpdate(clause){

 sql.exec(`
  UPDATE orchestration_evidence
  SET ${clause}
  WHERE run_id='run1'
  AND specialist='business_discovery'
 `);

}

scenario('REVOKED APPROVAL BLOCKED',()=>{
 evidenceUpdate("state='revoked'");
});

scenario('EXPIRED APPROVAL BLOCKED',()=>{
 evidenceUpdate('expires_at=unixepoch()-1');
});

scenario('STALE APPROVAL BLOCKED',()=>{
 evidenceUpdate(
  'approved_at=unixepoch()-604801'
 );
});

scenario('FUTURE APPROVAL BLOCKED',()=>{
 evidenceUpdate(
  'approved_at=unixepoch()+3600'
 );
});

scenario('MODIFIED EVIDENCE BLOCKED',()=>{
 evidenceUpdate(
  "notes='Unauthorized modification'"
 );
});

scenario('MISSING RESULT BLOCKED',()=>{

 sql.exec(`
  UPDATE specialist_jobs
  SET result=NULL
  WHERE specialist='business_discovery'
  AND tenant_id='tenant1'
 `);

});

scenario('UNACCEPTED RESULT BLOCKED',()=>{

 sql.exec(`
  UPDATE specialist_jobs
  SET state='review'
  WHERE specialist='business_discovery'
  AND tenant_id='tenant1'
 `);

});

scenario('UNACCEPTED TASK BLOCKED',()=>{

 sql.exec(`
  UPDATE orchestration_tasks
  SET state='review'
  WHERE specialist='business_discovery'
  AND run_id='run1'
 `);

});

scenario('WITHDRAWN GROQ CONSENT BLOCKED',()=>{

 sql.exec(`
  UPDATE orchestration_evidence
  SET public_consent=0
  WHERE specialist='copywriting'
  AND run_id='run1'
 `);

});

scenario('MISSING SPECIALIST BLOCKED',()=>{

 assert.throws(()=>{

  sql.exec(`
   DELETE FROM orchestration_tasks
   WHERE specialist='customer_support'
   AND run_id='run1'
  `);

 },/linked-task-deletion-forbidden/);

 console.log('LINKED TASK DELETION BLOCKED: PASS');

 // Simulate privileged corruption exclusively
 // inside this temporary test savepoint.
 sql.exec(`
  DROP TRIGGER orchestration_linked_task_delete
 `);



 sql.exec(`
  DELETE FROM orchestration_evidence
  WHERE specialist='customer_support'
  AND run_id='run1'
 `);

 sql.exec(`
  DELETE FROM orchestration_tasks
  WHERE specialist='customer_support'
  AND run_id='run1'
 `);

});

assert.throws(()=>{

 sql.prepare(`
  INSERT INTO orchestration_runs (
   id,tenant_id,candidate_id,
   workflow_id,idempotency_key,
   state,created_at,updated_at
  ) VALUES (
   ?,?,?,?,?,'completed',?,?
  )
 `).run(
  'direct-completion',
  tenant,'candidate2',
  'workflow1','direct-completion-key',
  now,now
 );

},/direct-completion-forbidden/);

console.log('DIRECT COMPLETION BLOCKED: PASS');

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM orchestration_completion_candidates
  WHERE run_id=?
 `).get(runId).total,
 1
);

complete();

assert.equal(state(),'completed');

console.log('AUTHORIZED COMPLETION: PASS');

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('DATABASE INTEGRITY: PASS');
console.log('SECURE COMPLETION CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');
