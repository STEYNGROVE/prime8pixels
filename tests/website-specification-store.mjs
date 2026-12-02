import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync,backup } from 'node:sqlite';
import { readFileSync,readdirSync,mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

let sql = new DatabaseSync(':memory:');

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
const vaultRequest = (query, data, token=operator, requestOrigin=origin, flags={}) => {
 const headers = {Authorization:'Bearer '+token};
 if (data) Object.assign(headers,{Origin:requestOrigin,'Content-Type':'application/json'});
 return (data ? vault.onRequestPost : vault.onRequestGet)({
  env:{...env,INFINITY_ENABLED:'true',...flags},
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

const copy = {
 headline:'Workshop <North>',introduction:'Independent bicycle repair.',about:'A local workshop.',
 services:[{name:'Repairs',description:'Bicycle repairs.'}],
 products:[{name:'Tube',description:'Inner tube.'}],faq:[{question:'Where?',answer:'At the workshop.'}],
 privacy:'Contact us about your information.'
};
const profile={
 name:'Workshop <North>',industry:'retail',location:'Cape Town',
 domain:'https://workshop.example',email:'bike@workshop.example',whatsapp:'27821234567',
 translations:{en:copy,af:{...copy,headline:'Fietswerkswinkel',about:'Plaaslike werkswinkel.'}},
 gallery:[{data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X9f0AAAAASUVORK5CYII=',en:'Bicycle',af:'Fiets'}],
 shareWithAI:true
};
const factsBody={action:'save-facts',candidate,profile,source:'https://workshop.example/evidence',
 confidence:'corroborated',verifiedOn:new Date().toISOString().slice(0,10)};
assert.equal((await vaultRequest('',{...factsBody,profile:{...profile,whatsapp:'javascript:1'}})).status,400);
assert.equal((await vaultRequest('',factsBody,outsider)).status,404);
assert.equal((await vaultRequest('',factsBody,customer)).status,401);
const factResponse=await vaultRequest('',factsBody);
assert.equal(factResponse.status,201);
const factRevision=await factResponse.json();
assert.equal(factRevision.state,'review');
assert.equal((await vaultRequest('view=fact&id='+factRevision.id,null,outsider)).status,404);
assert.equal((await vaultRequest('',{action:'create',run:run.id,fact:factRevision.id})).status,409);
const factDecision={action:'review-facts',id:factRevision.id,sha256:factRevision.sha256};
assert.equal((await vaultRequest('',{...factDecision,sha256:'0'.repeat(64),state:'approved'})).status,409);
assert.equal((await vaultRequest('',{...factDecision,state:'approved'})).status,200);
const factsDetail=await (await vaultRequest('view=fact&id='+factRevision.id)).json();
assert.deepEqual(factsDetail.events.map(event=>event.state),['approved']);
const {loadSpecialistBusinessContext}=await import('../functions/lib/business-facts.mjs');
assert.deepEqual(await loadSpecialistBusinessContext(db,tenant,workflow,'en'),{
 industry:'retail',serviceCount:1,productCount:1
});
assert.equal(await loadSpecialistBusinessContext(db,other,workflow,'en'),null);
const siteSpecResponse=await vaultRequest('',{action:'create',run:run.id,fact:factRevision.id,parent:first.id});
assert.equal(siteSpecResponse.status,201);
const siteSpec=await siteSpecResponse.json();
const siteDetail=await (await vaultRequest('id='+siteSpec.id)).json();
assert.equal(siteDetail.fact_id,factRevision.id);
assert.equal(siteDetail.parent_id,first.id);
const siteAction={id:siteSpec.id,sha256:siteSpec.sha256};
assert.equal((await vaultRequest('',{...siteAction,action:'approved'})).status,200);
const siteArtifactResponse=await vaultRequest('',{...siteAction,action:'generate'});
assert.equal(siteArtifactResponse.status,200);
const siteArtifact=await siteArtifactResponse.json();
assert.match(siteArtifact.package_sha256,/^[a-f0-9]{64}$/);
const zipResponse=await vaultRequest('id='+siteArtifact.id+'&view=package');
assert.equal(zipResponse.headers.get('content-type'),'application/zip');
const zip=Buffer.from(await zipResponse.arrayBuffer());
const {sha256Bytes}=await import('../functions/lib/website-package.mjs');
assert.equal(await sha256Bytes(zip),siteArtifact.package_sha256);
const unzip=spawnSync('python3',['-c',`
import io, sys, zipfile
p=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert p.testzip() is None
assert len([f for f in p.namelist() if f.endswith('.html')])==14
assert b'Fietswerkswinkel' in p.read('af/index.html')
assert b'ha-XX' not in p.read('af/index.html')
assert b'wa.me/27821234567' in p.read('contact.html')
assert b'https://workshop.example/af/gallery.html' in p.read('sitemap.xml')
assert b'Sitemap:' in p.read('robots.txt')
assert b'Workshop &lt;North&gt;' in p.read('index.html')
assert p.read('assets/site.css')
`],{input:zip,encoding:'utf8'});
assert.equal(unzip.status,0,unzip.stderr);
const packageQuality=await (await vaultRequest('id='+siteArtifact.id+'&view=quality')).json();
assert.equal(packageQuality.quality.passed,true);
const packageComparison=await (await vaultRequest('id='+siteArtifact.id+'&view=compare&against='+otherArtifact.id)).json();
assert.equal(packageComparison.current.quality.passed,true);
assert.equal(packageComparison.identical,false);
assert.ok(packageComparison.changedFiles.includes('af/faq.html'));
assert.equal((await vaultRequest('id='+siteArtifact.id+'&view=download')).headers.get('content-type'),'application/zip');
const previewAfrikaans=await (await vaultRequest('id='+siteArtifact.id+'&view=preview&lang=af&page=gallery')).text();
assert.match(previewAfrikaans,/lang="af-ZA"/);
assert.match(previewAfrikaans,/alt="Fiets"/);
assert.equal((await vaultRequest('id='+siteArtifact.id+'&view=preview&page=..')).status,400);

const delivery = await import('../functions/api/delivery.js');
const callDelivery=(token,body,query='')=> {
 const action=body?delivery.onRequestPost:delivery.onRequestGet;
 return action({env:{...env,DELIVERY_ENABLED:'true'},request:new Request(origin+'/api/delivery?'+query,{
  method:body?'POST':'GET',
  headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json'},
  ...(body&&{body:JSON.stringify(body)})
 })});
};
assert.equal((await callDelivery(customer,null,'artifacts='+workflow)).status,200);
assert.equal((await (await callDelivery(outsider,null,'artifacts='+workflow)).json()).artifacts.length,0);
assert.ok((await (await callDelivery(operator,null,'artifacts='+workflow)).json()).artifacts.some(row=>row.id===siteArtifact.id));
const reviewed=await callDelivery(operator,{action:'advance',id:workflow,version:1,
 confirmed:true,evidence:'Reviewed the private bilingual export',artifactId:siteArtifact.id});
assert.equal(reviewed.status,200);
const quoted=await callDelivery(operator,{action:'advance',id:workflow,version:2,confirmed:true,
 evidence:'Approved catalogue pricing',plan:1,extras:[],commercialCosts:{
  labourHours:1,paymentFeeBps:0,hostingCents:0,computeCents:0,overheadCents:0,contingencyCents:0
 }});
assert.equal(quoted.status,200);
const quoteEvent=sql.prepare("SELECT evidence FROM delivery_events WHERE workflow_id=? AND task='prepare-quote'").get(workflow);
assert.equal(JSON.parse(quoteEvent.evidence).facts.sha256,factRevision.sha256);

const duplicateSpec=await (await vaultRequest('',{action:'create',run:run.id,fact:factRevision.id,parent:siteSpec.id})).json();
const duplicateAction={id:duplicateSpec.id,sha256:duplicateSpec.sha256};
assert.equal((await vaultRequest('',{...duplicateAction,action:'approved'})).status,200);
const retainedArtifact=await (await vaultRequest('',{...duplicateAction,action:'generate'})).json();
const revised=await (await vaultRequest('',{...factsBody,parent:factRevision.id,profile:{...profile,name:'Revised workshop'}})).json();
assert.equal(revised.version,2);
assert.equal((await vaultRequest('',{...factDecision,state:'revoked'})).status,200);
assert.equal((await vaultRequest('id='+siteArtifact.id+'&view=package')).status,404);
assert.equal((await vaultRequest('',{...siteAction,action:'generate'})).status,409);
const archive={action:'archive',id:siteArtifact.id,sha256:siteArtifact.sha256};
assert.equal((await vaultRequest('',archive,outsider)).status,409);
assert.equal((await vaultRequest('',archive,operator,origin,{ARTIFACT_RETENTION_DAYS:'1'})).status,200);
const deletion={...archive,action:'delete-artifact'};
assert.equal((await vaultRequest('',deletion)).status,403);
const enabledDeletion={ARTIFACT_DELETION_ENABLED:'true'};
assert.equal((await vaultRequest('',deletion,operator,origin,enabledDeletion)).status,409);
sql.prepare('UPDATE credentials SET expires_at=? WHERE tenant_id=?').run(now+3*86400,tenant);
sql.function('unixepoch',()=>now+2*86400);
assert.equal((await vaultRequest('',deletion,operator,origin,enabledDeletion)).status,200);
sql.function('unixepoch',()=>Math.floor(Date.now()/1000));
assert.equal(sql.prepare('SELECT id FROM website_artifacts WHERE id=?').get(siteArtifact.id),undefined);
assert.deepEqual(sql.prepare('SELECT action FROM website_artifact_retention_events WHERE artifact_id=? ORDER BY occurred_at')
 .all(siteArtifact.id).map(row=>row.action),['archived','deleted']);
console.log('APPROVED BUSINESS FACTS, ZIP PROVENANCE, COMMERCIAL LINK AND AUDITED RETENTION: PASS');

const privacyApi=await import('../functions/api/privacy.js');
const restoreMiddleware=await import('../functions/api/_middleware.js');
const privacy=(query,body,token=operator,flags={})=>{
 const endpoint=body?privacyApi.onRequestPost:privacyApi.onRequestGet;
 return endpoint({env:{...env,INFINITY_ENABLED:'true',...flags},request:new Request(origin+'/api/privacy?'+query,{
  method:body?'POST':'GET',
  headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json'},
  ...(body&&{body:JSON.stringify(body)})
 })});
};
sql.prepare("UPDATE commercial_candidates SET draft=?,draft_state='accepted' WHERE id=?")
 .run('Synthetic business draft with approved fact / '+factRevision.sha256,candidate);
const impact=await (await privacy('fact='+factRevision.id)).json();
assert.ok(impact.categories.includes('email'));
assert.ok(impact.categories.includes('image'));
assert.equal(impact.linkedQuotes,1);
assert.equal(impact.linkedDrafts,1);
assert.ok(impact.derived.some(item=>item.artifact_id===retainedArtifact.id));
assert.equal((await privacy('fact='+factRevision.id,null,outsider)).status,404);
assert.equal((await privacy('fact='+factRevision.id,null,customer)).status,401);
const requestBody={confirmed:true,fact:factRevision.id,sha256:factRevision.sha256};
const erasure=await (await privacy('',{...requestBody,action:'request',kind:'erasure'})).json();
assert.equal(erasure.state,'requested');
assert.equal((await privacy('',{...requestBody,action:'request',kind:'erasure'})).status,409);
const decision={...requestBody,id:erasure.id};
assert.equal((await privacy('',{...decision,sha256:'0'.repeat(64),action:'approve'})).status,409);
assert.equal((await privacy('',{...decision,action:'erase'},operator,{PRIVACY_ERASURE_ENABLED:'true'})).status,409);
const temporary=mkdtempSync(join(tmpdir(),'prime8-erasure-'));
const snapshot=join(temporary,'pre-erasure.db');
process.on('exit',()=>{
 try {sql.close();} catch {}
 rmSync(temporary,{recursive:true,force:true});
});
await backup(sql,snapshot);
assert.equal((await privacy('',{...decision,action:'approve'},operator,{PRIVACY_ERASURE_WAIT_DAYS:'1'})).status,200);
assert.equal((await vaultRequest('view=fact&id='+factRevision.id)).status,404);
assert.equal(sql.prepare('SELECT state FROM website_artifacts WHERE id=?').get(retainedArtifact.id).state,'archived');
assert.equal((await privacy('',{...decision,action:'erase'})).status,403);
assert.equal((await privacy('',{...decision,action:'erase'},operator,{PRIVACY_ERASURE_ENABLED:'true'})).status,409);
const clock=Math.floor(Date.now()/1000);
sql.function('unixepoch',()=>clock+2*86400);
const verified=await (await privacy('',{...decision,action:'erase'},operator,{
 PRIVACY_ERASURE_ENABLED:'true',PRIVACY_BACKUP_WINDOW_DAYS:'7'
})).json();
sql.function('unixepoch',()=>Math.floor(Date.now()/1000));
assert.equal(verified.live_erasure_verified,true);
assert.equal(verified.backup_expires_at-verified.completed_at,7*86400);
assert.equal(verified.providerWindowElapsed,false);
const disappeared=sql.prepare('SELECT profile_json,source FROM business_fact_versions WHERE id=?').get(factRevision.id);
assert.equal(disappeared.profile_json,'{}');
assert.equal(disappeared.source,'');
assert.equal(sql.prepare('SELECT html FROM website_artifacts WHERE id=?').get(retainedArtifact.id).html,' ');
assert.equal(sql.prepare('SELECT draft FROM commercial_candidates WHERE id=?').get(candidate).draft,null);
assert.equal(JSON.parse(sql.prepare("SELECT evidence FROM delivery_events WHERE workflow_id=? AND task='prepare-quote'").get(workflow).evidence).facts,undefined);
const journal=await (await privacy('view=ledger')).json();
assert.equal(JSON.parse(journal.ledger).entries.length,1);
assert.equal(journal.ledger.includes(profile.email),false);
assert.equal((await privacy('',{action:'replay',confirmed:true,ledger:journal.ledger},operator,{
 PRIVACY_ERASURE_ENABLED:'true'
})).status,403);

sql.close();
sql=new DatabaseSync(snapshot);
sql.exec('PRAGMA foreign_keys=ON');
assert.notEqual(sql.prepare('SELECT profile_json FROM business_fact_versions WHERE id=?').get(factRevision.id).profile_json,'{}');
const restoreFlags={PRIVACY_ERASURE_ENABLED:'true',PRIVACY_RESTORE_HOLD:'true',PRIVACY_RESTORE_LEDGER_SHA256:journal.sha256};
const blocked=restoreMiddleware.onRequest({request:new Request(origin+'/api/website-vault'),env:restoreFlags,
 next(){throw Error('hold did not prevent dispatch');}});
assert.equal(blocked.status,503);
assert.equal((await privacy('',{action:'replay',confirmed:true,ledger:journal.ledger+' '},operator,restoreFlags)).status,409);
assert.equal((await privacy('',{action:'replay',confirmed:true,ledger:journal.ledger},outsider,restoreFlags)).status,409);
const replay=await (await privacy('',{action:'replay',confirmed:true,ledger:journal.ledger},operator,restoreFlags)).json();
assert.deepEqual(replay,{verified:1,sha256:journal.sha256,holdRemains:true});
const confirmation=await (await privacy('view=verify&fact='+factRevision.id)).json();
assert.equal(confirmation.live_erasure_verified,true);
assert.equal((await privacy('',{action:'replay',confirmed:true,ledger:journal.ledger},operator,restoreFlags)).status,200);
const third=await (await vaultRequest('',{...factsBody,parent:revised.id,profile:{...profile,name:'Corrected workshop'}})).json();
assert.equal((await vaultRequest('',{action:'review-facts',id:third.id,sha256:third.sha256,state:'approved'})).status,200);
const correctionBody={action:'request',kind:'correction',confirmed:true,fact:revised.id,sha256:revised.sha256,replacement:third.id};
const correction=await (await privacy('',correctionBody)).json();
assert.equal(correction.state,'requested');
assert.equal((await privacy('',{...correctionBody,action:'approve',id:correction.id})).status,200);
assert.equal((await vaultRequest('view=fact&id='+revised.id)).status,404);
assert.equal((await vaultRequest('view=fact&id='+third.id)).status,200);
console.log('FACT IMPACT, CORRECTION, ERASURE, BACKUP EXPIRY AND RESTORE LEDGER REPLAY: PASS');

// Deliberate corruption in disposable test database.

sql.exec(`
 DROP TRIGGER website_specification_immutable;
 DROP TRIGGER website_specification_identity_lock;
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
