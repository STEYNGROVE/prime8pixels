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

const task=sql.prepare(`
 SELECT * FROM orchestration_tasks
 WHERE id='task1'
`).get();

const linkedJob=sql.prepare(`
 SELECT * FROM specialist_jobs
 WHERE id='job1'
`).get();

const run=sql.prepare(`
 SELECT * FROM orchestration_runs
 WHERE id='run1'
`).get();

assert.ok(task);
assert.ok(linkedJob);
assert.ok(run);

function replaceRow(table,row){

 const columns=Object.keys(row);

 const placeholders=columns.map(
  ()=>'?'
 ).join(',');

 return sql.prepare(
  'INSERT OR REPLACE INTO '+table+
  ' ('+columns.join(',')+') VALUES ('+
  placeholders+')'
 ).run(...Object.values(row));

}

for(const recursive of [0,1]){

 sql.exec(
  'PRAGMA recursive_triggers='+recursive
 );

 console.log(
  'RECURSIVE TRIGGERS: '+recursive
 );

 assert.throws(
  ()=>replaceRow(
   'orchestration_tasks',task
  ),
  /replacement-forbidden/
 );

 console.log('TASK REPLACEMENT BLOCKED: PASS');

 assert.throws(
  ()=>replaceRow(
   'specialist_jobs',linkedJob
  ),
  /replacement-forbidden/
 );

 console.log('JOB REPLACEMENT BLOCKED: PASS');

 assert.throws(
  ()=>replaceRow(
   'orchestration_runs',run
  ),
  /replacement-forbidden/
 );

 console.log('RUN REPLACEMENT BLOCKED: PASS');

 assert.throws(
  ()=>replaceRow(
   'orchestration_runs',
   {...run,id:'replacement-run'}
  ),
  /replacement-forbidden/
 );

 console.log('IDEMPOTENCY REPLACEMENT BLOCKED: PASS');

 assert.throws(
  ()=>replaceRow(
   'orchestration_runs',
   {
    ...run,
    id:'replacement-run',
    idempotency_key:'replacement-key'
   }
  ),
  /replacement-forbidden/
 );

 console.log('ACTIVE RUN REPLACEMENT BLOCKED: PASS');

 assert.deepEqual(
  sql.prepare(`
   SELECT * FROM orchestration_tasks
   WHERE id='task1'
  `).get(),
  task
 );

 assert.deepEqual(
  sql.prepare(`
   SELECT * FROM specialist_jobs
   WHERE id='job1'
  `).get(),
  linkedJob
 );

 assert.deepEqual(
  sql.prepare(`
   SELECT * FROM orchestration_runs
   WHERE id='run1'
  `).get(),
  run
 );

 console.log('ORIGINAL RECORDS PRESERVED: PASS');

}

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('DATABASE INTEGRITY: PASS');
console.log('REPLACEMENT CERTIFICATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
