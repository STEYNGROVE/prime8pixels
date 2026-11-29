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

const {
 createWebsiteArtifact,
 readWebsiteArtifact
} = await import(
 '../functions/lib/website-artifact-store.mjs'
);

const specification = {
 business:'Synthetic business',
 headline:'Local business website',
 summary:'Authorization certification fixture.',
 items:'Service one\nService two'
};

const tasks=sql.prepare(`
 SELECT id,specialist,module,mode
 FROM orchestration_tasks
 WHERE tenant_id=? AND run_id=?
`).all(tenant,run.id);

assert.equal(tasks.length,21);

// Seed accepted synthetic specialist results.
// All database authorization triggers remain active.

for(const task of tasks){

 const jobId=crypto.randomUUID();
 const evidenceId=crypto.randomUUID();

 const notes='Synthetic authorization fixture';

 sql.prepare(`
  INSERT INTO specialist_jobs (
   id,tenant_id,workflow_id,
   specialist,module,state,language,
   notes,result,created_at,updated_at
  ) VALUES (
   ?,?,?,?,?,'accepted','en',?,?,?,?
  )
 `).run(
  jobId,tenant,workflow,
  task.specialist,task.module,
  notes,
  JSON.stringify({type:'synthetic-fixture'}),
  now,now
 );

 sql.prepare(`
  INSERT INTO orchestration_evidence (
   id,tenant_id,run_id,specialist,
   notes,public_consent,state,
   approved_by,approved_at,expires_at,
   created_at,updated_at
  ) VALUES (
   ?,?,?,?,?,?,'approved',?,?,?,?,?
  )
 `).run(
  evidenceId,tenant,run.id,
  task.specialist,notes,
  task.mode==='groq'?1:0,
  'synthetic-operator',
  now,now+86400,now,now
 );

 sql.prepare(`
  UPDATE orchestration_tasks
  SET specialist_job_id=?,
      state='accepted',
      updated_at=?
  WHERE id=? AND tenant_id=?
 `).run(jobId,now,task.id,tenant);
}

const authorized=sql.prepare(`
 SELECT COUNT(*) AS count
 FROM orchestration_authorized_dependencies
 WHERE tenant_id=? AND run_id=?
`).get(tenant,run.id);

assert.equal(authorized.count,21);

console.log('21 SPECIALIST AUTHORIZATIONS: PASS');

sql.prepare(`
 UPDATE orchestration_runs
 SET state='completed',updated_at=?
 WHERE tenant_id=? AND id=?
`).run(now,tenant,run.id);

console.log('SECURE COMPLETION TRIGGER: PASS');



const {
 assembleWebsiteIntelligence
}=await import(
 '../functions/lib/website-intelligence.mjs'
);

const draft=JSON.stringify({
 type:'groq-draft',
 draft:{
  headline:'Proposed website headline',
  draft:'Synthetic proposed website content.',
  recommendations:['Service section'],
  assumptions:['Requires verification']
 }
});

sql.prepare(`
 UPDATE specialist_jobs
 SET result=?
 WHERE tenant_id=? AND workflow_id=?
 AND specialist IN (
  'copywriting',
  'website_architecture',
  'brand_development'
 )
`).run(draft,tenant,workflow);



const {
 createSpecification,
 readSpecification
}=await import(
 '../functions/lib/website-specification-store.mjs'
);

const first=await createSpecification(
 db,tenant,run.id
);

assert.equal(first.version,1);
assert.equal(first.state,'review');
assert.equal(first.publicationEnabled,false);
assert.equal(first.outboundEnabled,false);

console.log('SPECIFICATION PERSISTENCE: PASS');

const stored=await readSpecification(
 db,tenant,first.id
);

assert.equal(stored.sha256,first.sha256);
assert.equal(stored.plan.specialistCount,21);
assert.equal(stored.plan.requiresContentApproval,true);
assert.equal(stored.plan.specification.contactApproved,false);

console.log('SPECIFICATION INTEGRITY: PASS');

assert.equal(
 await readSpecification(db,other,first.id),
 null
);

await assert.rejects(
 createSpecification(db,other,run.id),
 /run-not-found/
);

console.log('CROSS-TENANT ISOLATION: PASS');

const versions=await Promise.all([
 createSpecification(db,tenant,run.id),
 createSpecification(db,tenant,run.id)
]);

assert.deepEqual(
 versions.map(x=>x.version).sort(),
 [2,3]
);

console.log('VERSION ALLOCATION: PASS');

assert.throws(()=>{
 sql.prepare(`
  UPDATE website_specifications
  SET specification_json='{}'
  WHERE id=?
 `).run(first.id);
},/immutable specification/);

assert.throws(()=>{
 sql.prepare(`
  UPDATE website_specifications
  SET sha256=?
  WHERE id=?
 `).run('0'.repeat(64),first.id);
},/immutable specification/);

console.log('IMMUTABLE CONTENT: PASS');

assert.throws(()=>{
 sql.prepare(`
  UPDATE website_specifications
  SET state='approved'
  WHERE id=?
 `).run(first.id);
});

console.log('APPROVAL METADATA REQUIRED: PASS');

assert.throws(()=>{
 sql.prepare(`
  INSERT OR REPLACE INTO website_specifications
  SELECT * FROM website_specifications
  WHERE id=?
 `).run(first.id);
},/specification already exists/);

console.log('REPLACEMENT DENIED: PASS');

const approval=sql.prepare(`
 SELECT id
 FROM orchestration_evidence
 WHERE tenant_id=? AND run_id=?
 LIMIT 1
`).get(tenant,run.id);

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='revoked'
 WHERE id=?
`).run(approval.id);

await assert.rejects(
 createSpecification(db,tenant,run.id),
 /specialist-authorization-incomplete/
);

console.log('REVOKED AUTHORIZATION DENIED: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='approved',expires_at=?
 WHERE id=?
`).run(now-1,approval.id);

await assert.rejects(
 createSpecification(db,tenant,run.id),
 /specialist-authorization-incomplete/
);

console.log('EXPIRED AUTHORIZATION DENIED: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET expires_at=?
 WHERE id=?
`).run(now+86400,approval.id);

const fourth=await createSpecification(
 db,tenant,run.id
);

assert.equal(fourth.version,4);

console.log('FAILED REQUESTS PRESERVE VERSION: PASS');

const {loadApprovedProofContext} = await import('../functions/lib/orchestration-dependencies.mjs');
const linkedJob = specialist => sql.prepare(`
 SELECT specialist_job_id FROM orchestration_tasks WHERE run_id=? AND specialist=?
`).get(run.id,specialist).specialist_job_id;
const scoreJob = linkedJob('opportunity_scoring');
const seoJob = linkedJob('seo_optimization');
const proofUpdate = sql.prepare('UPDATE specialist_jobs SET result=? WHERE id=?');
proofUpdate.run(JSON.stringify({type:'recorded-qualification',score:75,notes:'Do not send raw evidence'}),scoreJob);
assert.deepEqual(await loadApprovedProofContext(db,tenant,seoJob,now),[
 {specialist:'opportunity_scoring',score:75}
]);
assert.deepEqual(await loadApprovedProofContext(db,other,seoJob,now),[]);
assert.deepEqual(await loadApprovedProofContext(db,tenant,seoJob,now+86400),[]);
assert.deepEqual(await loadApprovedProofContext(db,tenant,linkedJob('lead_verification'),now),[]);
console.log('BOUNDED UPSTREAM PROOF TRANSFER AND TENANT ISOLATION: PASS');

const vault = await import('../functions/api/website-vault.js');
const {digest} = await import('../functions/lib/http.mjs');
const operator = 'a'.repeat(64);
const customer = 'b'.repeat(64);
const outsider = 'c'.repeat(64);
const credential = sql.prepare('INSERT INTO credentials VALUES (?,?,?,?)');
credential.run(await digest(operator),tenant,'operator',now+600);
credential.run(await digest(customer),tenant,'customer',now+600);
credential.run(await digest(outsider),other,'operator',now+600);
const origin = 'https://vault.example';
const vaultRequest = (query, data, token=operator, requestOrigin=origin) => {
 const headers = {Authorization:'Bearer '+token};
 if (data) Object.assign(headers,{Origin:requestOrigin,'Content-Type':'application/json'});
 return (data ? vault.onRequestPost : vault.onRequestGet)({
  env:{...env,INFINITY_ENABLED:'true'},
  request:new Request(origin+'/api/website-vault?'+query,{
   headers, method:data ? 'POST' : 'GET', body:data && JSON.stringify(data)
  })
 });
};
const payload = action => ({action,id:fourth.id,sha256:fourth.sha256});
assert.equal((await vaultRequest('view=runs',null,customer)).status,401);
assert.equal((await vaultRequest('id='+fourth.id,null,outsider)).status,404);
assert.equal((await (await vaultRequest('view=runs')).json()).runs[0].id,run.id);
assert.equal((await (await vaultRequest('run='+run.id)).json()).specifications.length,4);
assert.equal((await vaultRequest('',payload('generate'))).status,409);
assert.equal((await vaultRequest('',payload('approved'),operator,'https://outside.example')).status,400);
assert.equal((await vaultRequest('',{...payload('approved'),sha256:'0'.repeat(64)})).status,409);
const expire = sql.prepare('UPDATE orchestration_evidence SET expires_at=? WHERE id=?');
expire.run(now-1,approval.id);
assert.equal((await vaultRequest('',payload('approved'))).status,409);
expire.run(now+86400,approval.id);
const reviews = await Promise.all([vaultRequest('',payload('approved')),vaultRequest('',payload('approved'))]);
assert.deepEqual(reviews.map(response=>response.status).sort(),[200,409]);
const detail = await (await vaultRequest('id='+fourth.id)).json();
assert.equal(detail.events.length,1);
assert.equal(detail.events[0].state,'approved');
assert.notEqual(detail.events[0].operator_ref,operator);
assert.notEqual(detail.events[0].operator_ref,await digest(operator));
assert.throws(()=>sql.exec('DELETE FROM website_specification_events'),/immutable website review/);
const generations = await Promise.all([vaultRequest('',payload('generate')),vaultRequest('',payload('generate'))]);
assert.deepEqual(generations.map(response=>response.status),[200,200]);
const [artifact,duplicate] = await Promise.all(generations.map(response=>response.json()));
assert.equal(artifact.id,duplicate.id);
assert.equal(artifact.specification_id,fourth.id);
const quality = await (await vaultRequest('id='+artifact.id+'&view=quality')).json();
assert.equal(quality.quality.scope,'static-source');
assert.equal(quality.quality.passed,true);
assert.equal(quality.sha256,artifact.sha256);
const secondApproval = {action:'approved',id:first.id,sha256:first.sha256};
assert.equal((await vaultRequest('',secondApproval)).status,200);
const otherArtifact = await (await vaultRequest('',{...secondApproval,action:'generate'})).json();
const compareQuery = 'id='+artifact.id+'&view=compare&against='+otherArtifact.id;
const comparison = await (await vaultRequest(compareQuery)).json();
assert.equal(comparison.identical,true);
assert.equal(comparison.byteChange,0);
assert.equal(comparison.previous.specificationId,first.id);
assert.equal((await vaultRequest(compareQuery,null,outsider)).status,404);
const preview = await vaultRequest('id='+artifact.id+'&view=preview');
assert.equal(preview.status,200);
assert.match(preview.headers.get('content-security-policy'),/sandbox/);
assert.equal(await digest(await preview.text()),artifact.sha256);
const download = await vaultRequest('id='+artifact.id+'&view=download');
assert.match(download.headers.get('content-disposition'),/^attachment/);
assert.equal((await vaultRequest('id='+artifact.id+'&view=preview',null,outsider)).status,404);
expire.run(now-1,approval.id);
assert.equal((await vaultRequest('',payload('generate'))).status,409);
assert.equal((await vaultRequest('',payload('revoked'))).status,200);
assert.equal((await vaultRequest('id='+artifact.id+'&view=download')).status,404);
const history = await (await vaultRequest('id='+fourth.id)).json();
assert.deepEqual(history.events.map(event=>event.state),['approved','revoked']);
expire.run(now+86400,approval.id);
console.log('AUTHENTICATED VAULT LIFECYCLE, TENANT ISOLATION AND CONCURRENT IDEMPOTENCE: PASS');

// Deliberate corruption in disposable test database.

sql.exec(`
 DROP TRIGGER website_specification_immutable
`);

sql.prepare(`
 UPDATE website_specifications
 SET sha256=?
 WHERE id=?
`).run('0'.repeat(64),first.id);

await assert.rejects(
 readSpecification(db,tenant,first.id),
 /specification-integrity-failed/
);

console.log('CORRUPTION DETECTION: PASS');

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
console.log('SPECIFICATION VAULT SUITE: PASS');
