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

const plan=await assembleWebsiteIntelligence(
 db,tenant,run.id
);

assert.equal(plan.specialistCount,21);
assert.equal(plan.specification.business,'Synthetic business');
assert.equal(plan.specification.industry,'hospitality');
assert.equal(plan.privateOnly,true);
assert.equal(plan.publicationEnabled,false);
assert.equal(plan.outboundEnabled,false);

assert.equal(
 plan.proposedContent.copywriting.headline,
 'Proposed website headline'
);

console.log('DATABASE INTELLIGENCE ASSEMBLY: PASS');
console.log('CANONICAL SPECIALIST IDENTITIES: PASS');
console.log('PRIVATE CONTENT BOUNDARY: PASS');

await assert.rejects(
 assembleWebsiteIntelligence(db,other,run.id),
 /run-not-found/
);

console.log('CROSS-TENANT INTELLIGENCE DENIED: PASS');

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
 assembleWebsiteIntelligence(db,tenant,run.id),
 /specialist-authorization-incomplete/
);

console.log('REVOKED INTELLIGENCE DENIED: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='approved',expires_at=?
 WHERE id=?
`).run(now-1,approval.id);

await assert.rejects(
 assembleWebsiteIntelligence(db,tenant,run.id),
 /specialist-authorization-incomplete/
);

console.log('EXPIRED INTELLIGENCE DENIED: PASS');
console.log('WEBSITE INTELLIGENCE SUITE: PASS');
