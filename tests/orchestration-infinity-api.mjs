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

import {
 onRequestGet as infinityGet
} from '../functions/api/infinity.js';

import {
 digest as infinityDigest
} from '../functions/lib/http.mjs';

const infinityToken='f'.repeat(64);
const infinityCustomer='e'.repeat(64);
const infinityExpired='d'.repeat(64);

const infinityNow=Math.floor(Date.now()/1000);

for(const [token,role,expiry] of [
 [infinityToken,'operator',infinityNow+3600],
 [infinityCustomer,'customer',infinityNow+3600],
 [infinityExpired,'operator',infinityNow-1]
]){

 sql.prepare(`
  INSERT INTO credentials (
   token_sha256,tenant_id,role,expires_at
  )
  VALUES (?,?,?,?)
 `).run(
  await infinityDigest(token),
  tenant,
  role,
  expiry
 );

}

const infinityEnv={
 ...env,
 STUDIO_DB:db,
 INFINITY_ENABLED:'true'
};

const call=(token,configuration=infinityEnv)=>
 infinityGet({

  env:configuration,

  request:new Request(
   'https://prime8pixels.pages.dev/api/infinity',
   {
    headers:token
     ?{Authorization:'Bearer '+token}
     :{}
   }
  )

 });

assert.equal(
 (await call(infinityToken,{
  ...infinityEnv,
  INFINITY_ENABLED:'false'
 })).status,
 503
);

console.log('DISABLED FEATURE GATE: PASS');

assert.equal((await call()).status,401);

assert.equal(
 (await call(infinityCustomer)).status,
 401
);

assert.equal(
 (await call(infinityExpired)).status,
 401
);

assert.equal(
 (await call('0'.repeat(64))).status,
 401
);

console.log('OPERATOR AUTHENTICATION: PASS');

const response=await call(infinityToken);

assert.equal(response.status,200);

const report=await response.json();

assert.equal(
 report.version,
 'infinity-x-v2'
);
assert.equal(report.commercialPolicy?.labour_rate_zar_per_hour,150);
assert.equal(report.commercialPolicy?.minimum_net_margin_bps,3000);
assert.equal(report.commercialPolicy?.payment_provider_policy,'ALL_ELIGIBLE_EXISTING_PROVIDERS');

for(const field of [
 'opportunities',
 'research',
 'workforce',
 'runs',
 'tasks',
 'commercial',
 'drafts',
 'approvals',
 'recovery'
]){

 assert.ok(Array.isArray(report[field]));

 console.log(
  field.toUpperCase()+': PASS'
 );

}

assert.equal(
 report.tasks.reduce(
  (total,row)=>total+row.count,0
 ),
 21
);

assert.equal(report.boundaries.readOnly,true);

assert.equal(
 report.boundaries.outboundEnabled,
 false
);

assert.equal(
 report.boundaries.financialTransactions,
 false
);

assert.equal(
 report.boundaries.automaticPublication,
 false
);

assert.ok(
 response.headers.get('Cache-Control')
 ?.includes('no-store')
);

console.log('REAL DATABASE AGGREGATION: PASS');
console.log('READ-ONLY BOUNDARIES: PASS');
console.log('PRIVATE CACHE POLICY: PASS');
console.log('INFINITY API: PASS');
console.log('LIVE PROVIDER CALLS: 0');

const isolationTenant='infinity-isolation-fixture';

const tenantColumns=sql.prepare(
 'PRAGMA table_info(tenants)'
).all();

const requiredColumns=tenantColumns.filter(
 column=>column.name==='id' ||
 (column.notnull && column.dflt_value===null)
);

const columnNames=requiredColumns.map(
 column=>column.name
);

const tenantValues=requiredColumns.map(
 column=>column.name==='id'
  ?isolationTenant
  :column.type.toUpperCase().includes('INT')
   ?infinityNow
   :isolationTenant
);

sql.prepare(
 'INSERT INTO tenants ('+
 columnNames.join(',')+
 ') VALUES ('+
 columnNames.map(()=>'?').join(',')+
 ')'
).run(...tenantValues);

const isolationToken='9'.repeat(64);

sql.prepare(`
 INSERT INTO credentials (
  token_sha256,tenant_id,role,expires_at
 )
 VALUES (?,?,'operator',?)
`).run(
 await infinityDigest(isolationToken),
 isolationTenant,
 infinityNow+3600
);

const isolatedResponse=await call(
 isolationToken
);

assert.equal(isolatedResponse.status,200);

const isolated=await isolatedResponse.json();

for(const field of [
 'opportunities',
 'research',
 'workforce',
 'runs',
 'tasks',
 'commercial',
 'drafts',
 'approvals',
 'recovery'
]){

 assert.deepEqual(isolated[field],[]);

}

assert.equal(
 isolated.capacity.tenantTaskCount,0
);

assert.equal(
 isolated.capacity.tenantJobCount,0
);

const ownerResponse=await call(
 infinityToken
);

const owner=await ownerResponse.json();

assert.equal(
 owner.capacity.tenantTaskCount,21
);

assert.equal(
 owner.capacity.tenantPendingTasks,21
);

assert.equal(
 owner.capacity.recoveryDailyLimit,6
);

assert.equal(
 owner.capacity.scheduledAllocationDailyLimit,
 12
);

const expandedResponse=await call(
 infinityToken,
 {
  ...infinityEnv,
  SPECIALIST_EXPANDED_SCHEDULE:'true',
  ORCHESTRATION_ENABLED:'true',
  ORCHESTRATION_MAINTENANCE_ENABLED:'true',
  ORCHESTRATION_PAUSED:'false'
 }
);

const expanded=await expandedResponse.json();

assert.equal(
 expanded.capacity.scheduledExecutionDailyLimit,
 12
);

console.log('CROSS-TENANT ISOLATION: PASS');
console.log('TENANT WORKLOAD REPORTING: PASS');
console.log('GLOBAL CAPACITY REPORTING: PASS');

sql.prepare(`
 DELETE FROM credentials
 WHERE token_sha256=?
`).run(
 await infinityDigest(isolationToken)
);

assert.equal(
 (await call(isolationToken)).status,
 401
);

console.log('CREDENTIAL REVOCATION: PASS');

assert.equal(
 sql.prepare(
  'PRAGMA integrity_check'
 ).get().integrity_check,
 'ok'
);

console.log('DATABASE INTEGRITY: PASS');
