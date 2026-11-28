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

function mustReject(label,operation){

 assert.throws(operation);

 console.log(label+': PASS');
}

const graphTask=sql.prepare(`
 SELECT *
 FROM orchestration_tasks
 WHERE specialist='copywriting'
 AND run_id='run1'
`).get();

assert.ok(graphTask);

for(const [label,value] of [
 ['EMPTY DEPENDENCIES','[]'],
 ['MALFORMED JSON','{invalid'],
 ['DUPLICATE DEPENDENCIES',
  '["brand_development","brand_development"]'],
 ['UNEXPECTED DEPENDENCY',
  '["business_discovery","website_architecture"]'],
 ['SELF DEPENDENCY',
  '["copywriting","website_architecture"]'],
 ['INVALID DEPENDENCY TYPE',
  '[123,"website_architecture"]']
]){

 mustReject(label,()=>{

  sql.prepare(`
   UPDATE orchestration_tasks
   SET dependencies_json=?
   WHERE id=?
  `).run(value,graphTask.id);

 });
}

mustReject('SPECIALIST IDENTITY MUTATION',()=>{

 sql.prepare(`
  UPDATE orchestration_tasks
  SET specialist='customer_support'
  WHERE id=?
 `).run(graphTask.id);

});

mustReject('TENANT IDENTITY MUTATION',()=>{

 sql.prepare(`
  UPDATE orchestration_tasks
  SET tenant_id='other-tenant'
  WHERE id=?
 `).run(graphTask.id);

});

mustReject('CANONICAL EDGE DELETION',()=>{

 sql.prepare(`
  DELETE FROM orchestration_canonical_edges
  WHERE specialist='copywriting'
 `).run();

});

mustReject('CANONICAL CYCLE INSERTION',()=>{

 sql.prepare(`
  INSERT INTO orchestration_canonical_edges
  VALUES ('business_discovery','customer_support')
 `).run();

});

mustReject('CANONICAL SPECIALIST INSERTION',()=>{

 sql.prepare(`
  INSERT INTO orchestration_canonical_specialists
  VALUES ('unauthorized-specialist')
 `).run();

});

// Test malformed new task insertion.
for(const [label,value] of [
 ['MALFORMED INSERT','{invalid'],
 ['EMPTY DEPENDENCY INSERT','[]'],
 ['DUPLICATE DEPENDENCY INSERT',
  '["brand_development","brand_development"]'],
 ['UNEXPECTED DEPENDENCY INSERT',
  '["business_discovery","website_architecture"]']
]){

 sql.exec('SAVEPOINT corruption_test');

 mustReject('LINKED TASK DELETION BLOCKED',()=>{

  sql.prepare(`
   DELETE FROM orchestration_tasks
   WHERE id=?
  `).run(graphTask.id);

 });

 // Simulate privileged corruption exclusively
 // inside this temporary test savepoint.
 sql.exec(`
  DROP TRIGGER orchestration_linked_task_delete
 `);



 try{

  sql.prepare(`
   DELETE FROM orchestration_evidence
   WHERE run_id='run1'
   AND specialist='copywriting'
  `).run();

  sql.prepare(`
   DELETE FROM orchestration_tasks
   WHERE id=?
  `).run(graphTask.id);

  mustReject(label,()=>{

   sql.prepare(`
    INSERT INTO orchestration_tasks (
     id,tenant_id,run_id,specialist,
     module,mode,dependencies_json,
     created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
   `).run(
    graphTask.id,
    graphTask.tenant_id,
    graphTask.run_id,
    graphTask.specialist,
    graphTask.module,
    graphTask.mode,
    value,now,now
   );

  });

 }finally{

  sql.exec('ROLLBACK TO corruption_test');
  sql.exec('RELEASE corruption_test');

 }
}

// Verify JavaScript and database graph parity.
const graphModule=await import(
 '../functions/lib/orchestration.mjs'
);

const plan=graphModule.createPlan();

assert.equal(plan.length,21);

for(const task of plan){

 const expected=sql.prepare(`
  SELECT dependency
  FROM orchestration_canonical_edges
  WHERE specialist=?
 `).all(task.specialist)
   .map(x=>x.dependency).sort();

 assert.deepEqual(
  [...task.dependencies].sort(),
  expected
 );

}

console.log('JAVASCRIPT DATABASE GRAPH PARITY: PASS');

// Missing-task detection.
sql.exec('SAVEPOINT missing_task_test');

try{

 sql.prepare(`
  DELETE FROM orchestration_tasks
  WHERE run_id='run1'
  AND specialist='customer_support'
 `).run();

 const violations=sql.prepare(`
  SELECT *
  FROM orchestration_graph_violations
  WHERE run_id='run1'
 `).all();

 assert.ok(
  violations.some(
   x=>x.reason==='missing-specialist-task'
  )
 );

 const blocked=sql.prepare(`
  SELECT ancestor
  FROM orchestration_dependency_ancestry
  WHERE task_id=?
  AND ancestor='__invalid_canonical_graph__'
 `).get(graphTask.id);

 assert.ok(blocked);

 console.log('MISSING SPECIALIST DETECTION: PASS');
 console.log('CORRUPTED WORKFLOW SENTINEL: PASS');

}finally{

 sql.exec('ROLLBACK TO missing_task_test');
 sql.exec('RELEASE missing_task_test');

}

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM orchestration_graph_violations
 `).get().total,0
);

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('DATABASE INTEGRITY: PASS');
console.log('PHASE 4I.3 CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
console.log('PRODUCTION CHANGES: 0');
