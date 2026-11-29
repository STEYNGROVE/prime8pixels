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
 listWebsiteArtifacts,
 readWebsiteArtifact
} = await import(
 '../functions/lib/website-artifact-store.mjs'
);

const specification = {
 business:'Synthetic certification business',
 headline:'Professional local services',
 summary:'Private website storage certification.',
 items:'Service one\nService two',
 email:'fixture@example.com',
 contactApproved:true
};

await assert.rejects(
 createWebsiteArtifact(
  db,tenant,run.id,specification
 ),
 /run-not-completed/
);

console.log('INCOMPLETE RUN DENIED: PASS');

await assert.rejects(
 createWebsiteArtifact(
  db,'unrelated-tenant',run.id,specification
 ),
 /run-not-found/
);

console.log('CROSS-TENANT CREATION DENIED: PASS');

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

const first = await createWebsiteArtifact(
 db,tenant,run.id,specification
);

assert.equal(first.version,1);
assert.equal(first.state,'private-draft');
assert.equal(first.publicationEnabled,false);

const saved = await readWebsiteArtifact(
 db,tenant,first.id
);

assert.equal(saved.sha256,first.sha256);
assert.ok(saved.html.includes(
 'Synthetic certification business'
));
assert.ok(!saved.html.includes(
 'fixture@example.com'
));

console.log('PERSISTENT STORAGE: PASS');
console.log('CONTACT APPROVAL BOUNDARY: PASS');

const next = await Promise.all([
 createWebsiteArtifact(
  db,tenant,run.id,specification
 ),
 createWebsiteArtifact(
  db,tenant,run.id,specification
 )
]);

assert.deepEqual(
 next.map(x=>x.version).sort(),
 [2,3]
);

console.log('VERSION ALLOCATION: PASS');

const versions = await listWebsiteArtifacts(
 db,tenant,run.id
);

assert.equal(versions.length,3);
assert.equal(versions[0].version,3);
assert.ok(!('html' in versions[0]));

assert.equal(
 await readWebsiteArtifact(
  db,'unrelated-tenant',first.id
 ),
 null
);

assert.deepEqual(
 await listWebsiteArtifacts(
  db,'unrelated-tenant',run.id
 ),
 []
);

console.log('CROSS-TENANT READ ISOLATION: PASS');

assert.throws(()=>{
 sql.prepare(`
  UPDATE website_artifacts
  SET html='tampered'
  WHERE id=?
 `).run(first.id);
});

console.log('IMMUTABLE HTML: PASS');

assert.throws(()=>{
 sql.prepare(`
  UPDATE website_artifacts
  SET state='approved'
  WHERE id=?
 `).run(first.id);
});

console.log('DIRECT APPROVAL DENIED: PASS');

// Deliberate corruption in disposable fixture
// to verify retrieval fails closed.

sql.exec(`
 DROP TRIGGER website_artifact_immutable;
 DROP TRIGGER website_artifact_identity_lock;
`);

sql.prepare(`
 UPDATE website_artifacts
 SET sha256=?
 WHERE id=?
`).run('0'.repeat(64),first.id);

await assert.rejects(
 readWebsiteArtifact(db,tenant,first.id),
 /artifact-integrity-failed/
);

console.log('CORRUPTION DETECTION: PASS');

console.log('ARTIFACT STORAGE INTEGRATION: PASS');
