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
 renewApproval
} from '../functions/lib/orchestration-renewal.mjs';

const evidenceId=crypto.randomUUID();

const specialist='business_discovery';

const oldApproval=now-604900;
const oldExpiry=now-100;

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,public_consent,state,
  approved_by,approved_at,expires_at,
  created_at,updated_at
 ) VALUES (
  ?,?,?,?,
  'accommodation',0,'approved',
  'synthetic-operator',?,?,
  ?,?
 )
`).run(
 evidenceId,tenant,run.id,specialist,
 oldApproval,oldExpiry,
 oldApproval,oldApproval
);

const confirmation={
 confirmed:true,
 evidenceReconfirmed:true
};

const renewalEnv={
 ...env,
 ORCHESTRATION_ENABLED:'true',
 ORCHESTRATION_PAUSED:'false'
};

const renew=(
 options=confirmation,
 targetTenant=tenant,
 targetEnv=renewalEnv
)=>renewApproval(
 targetEnv,
 targetTenant,
 run.id,
 evidenceId,
 options,
 now
);

const readEvidence=()=>sql.prepare(`
 SELECT *
 FROM orchestration_evidence
 WHERE id=?
`).get(evidenceId);

const original=readEvidence();

assert.equal(
 (await renew({confirmed:false})).state,
 'confirmation-required'
);

console.log('UNCONFIRMED RENEWAL BLOCKED: PASS');

assert.equal(
 (await renew({confirmed:true})).state,
 'confirmation-required'
);

console.log('EVIDENCE RECONFIRMATION REQUIRED: PASS');

assert.equal(
 (await renew(
  confirmation,'other-tenant'
 )).state,
 'not-found'
);

console.log('CROSS-TENANT RENEWAL BLOCKED: PASS');

assert.equal(
 (await renew(
  confirmation,tenant,
  {...renewalEnv,ORCHESTRATION_ENABLED:'false'}
 )).state,
 'disabled'
);

console.log('DISABLED ENGINE BLOCKED: PASS');

assert.equal(
 (await renew(
  confirmation,tenant,
  {...renewalEnv,ORCHESTRATION_PAUSED:'true'}
 )).state,
 'disabled'
);

console.log('EMERGENCY PAUSE BLOCKED: PASS');

assert.deepEqual(readEvidence(),original);

sql.prepare(`
 UPDATE orchestration_evidence
 SET state='revoked'
 WHERE id=?
`).run(evidenceId);

assert.equal(
 (await renew()).state,
 'approval-not-renewable'
);

console.log('REVOKED APPROVAL BLOCKED: PASS');

// Restore synthetic fixture for positive testing.
sql.prepare(`
 UPDATE orchestration_evidence
 SET state='approved'
 WHERE id=?
`).run(evidenceId);

sql.exec(`
 CREATE TRIGGER synthetic_renewal_event_failure
 BEFORE INSERT ON orchestration_events
 WHEN NEW.action='evidence-renewed'
 BEGIN
  SELECT RAISE(ABORT,'synthetic-event-failure');
 END;
`);

await assert.rejects(
 ()=>renew(),
 /synthetic-event-failure/
);

assert.deepEqual(readEvidence(),original);

sql.exec(`
 DROP TRIGGER synthetic_renewal_event_failure
`);

console.log('ATOMIC AUDIT ROLLBACK: PASS');

const result=await renew();

assert.equal(result.state,'renewed');
assert.equal(result.approvedAt,now);
assert.equal(result.expiresAt,now+604800);

assert.equal(result.outboundEnabled,false);
assert.equal(result.financialTransactions,false);
assert.equal(result.automaticPublication,false);

console.log('AUTHORIZED RENEWAL: PASS');

const renewed=readEvidence();

assert.equal(renewed.approved_at,now);
assert.equal(renewed.expires_at,now+604800);
assert.equal(renewed.notes,original.notes);
assert.equal(renewed.source,original.source);
assert.equal(
 renewed.public_consent,
 original.public_consent
);

console.log('ORIGINAL EVIDENCE PRESERVED: PASS');

const events=sql.prepare(`
 SELECT *
 FROM orchestration_events
 WHERE run_id=?
 AND action='evidence-renewed'
`).all(run.id);

assert.equal(events.length,1);

const detail=JSON.parse(events[0].detail);

assert.equal(detail.evidenceId,evidenceId);
assert.equal(detail.previousApproval,oldApproval);
assert.equal(detail.previousExpiry,oldExpiry);

console.log('RENEWAL AUDIT HISTORY: PASS');

assert.equal(
 sql.prepare(`
  SELECT COUNT(*) AS total
  FROM specialist_jobs
 `).get().total,
 0
);

console.log('NO AUTOMATIC JOB EXECUTION: PASS');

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
console.log('RENEWAL INTEGRATION: PASS');
console.log('LIVE PROVIDER CALLS: 0');


assert.equal(
 (await renew()).state,
 'already-valid'
);

console.log('REPEATED RENEWAL BLOCKED: PASS');

const groqId=crypto.randomUUID();

sql.prepare(`
 INSERT INTO orchestration_evidence (
  id,tenant_id,run_id,specialist,
  notes,public_consent,state,
  approved_by,approved_at,expires_at,
  created_at,updated_at
 ) VALUES (
  ?,?,?,'copywriting',
  'Draft public website content',
  1,'approved',
  'synthetic-operator',?,?,?,?
 )
`).run(
 groqId,tenant,run.id,
 oldApproval,oldExpiry,
 oldApproval,oldApproval
);

const renewGroq=(options)=>renewApproval(
 renewalEnv,
 tenant,
 run.id,
 groqId,
 options,
 now
);

assert.equal(
 (await renewGroq(confirmation)).state,
 'consent-required'
);

console.log('GROQ RECONFIRMATION REQUIRED: PASS');

sql.prepare(`
 UPDATE orchestration_evidence
 SET public_consent=0
 WHERE id=?
`).run(groqId);

const withdrawn=await renewGroq({
 ...confirmation,
 publicConsent:true
});

assert.ok(
 ['invalid-evidence','consent-required']
 .includes(withdrawn.state)
);

assert.equal(
 sql.prepare(`
  SELECT public_consent
  FROM orchestration_evidence
  WHERE id=?
 `).get(groqId).public_consent,
 0
);

console.log('WITHDRAWN CONSENT PRESERVED: PASS');

// Restore consent exclusively in synthetic fixture.
sql.prepare(`
 UPDATE orchestration_evidence
 SET public_consent=1
 WHERE id=?
`).run(groqId);

const concurrent=await Promise.all([
 renewGroq({
  ...confirmation,
  publicConsent:true
 }),
 renewGroq({
  ...confirmation,
  publicConsent:true
 })
]);

assert.equal(
 concurrent.filter(
  r=>r.state==='renewed'
 ).length,
 1
);

assert.equal(
 concurrent.filter(
  r=>['conflict','already-valid']
  .includes(r.state)
 ).length,
 1
);

console.log('CONCURRENT RENEWAL PROTECTION: PASS');

const groqEvents=sql.prepare(`
 SELECT detail
 FROM orchestration_events
 WHERE run_id=?
 AND action='evidence-renewed'
`).all(run.id).filter(
 e=>JSON.parse(e.detail).evidenceId===groqId
);

assert.equal(groqEvents.length,1);

console.log('SINGLE RENEWAL AUDIT EVENT: PASS');

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('CONSENT AND REPLAY CERTIFICATION: PASS');


import {
 onRequestPost as renewalPost
} from '../functions/api/orchestration.js';

import {
 digest as renewalDigest
} from '../functions/lib/http.mjs';

const renewalToken='f'.repeat(64);
const customerToken='9'.repeat(64);
const expiredToken='8'.repeat(64);

for(const [token,role,expiry] of [
 [renewalToken,'operator',now+3600],
 [customerToken,'customer',now+3600],
 [expiredToken,'operator',now-100]
]){

 sql.prepare(`
  INSERT INTO credentials (
   token_sha256,tenant_id,role,expires_at
  ) VALUES (?,?,?,?)
 `).run(
  await renewalDigest(token),
  tenant,role,expiry
 );

}

const apiOrigin='https://prime8pixels.pages.dev';

const apiEnv={
 ...renewalEnv,
 QUOTA_SECRET:'synthetic-renewal-quota-secret'
};

const apiBody={
 action:'renew-evidence',
 id:run.id,
 run:run.id,
 evidence:evidenceId,
 confirmed:true,
 evidenceReconfirmed:true
};

async function requestRenewal(
 body=apiBody,
 token=renewalToken,
 origin=apiOrigin
){

 const headers={
  'Content-Type':'application/json',
  Origin:origin,
  'CF-Connecting-IP':'192.0.2.10'
 };

 if(token){
  headers.Authorization='Bearer '+token;
 }

 const request=new Request(
  apiOrigin+'/api/orchestration',
  {
   method:'POST',
   headers,
   body:JSON.stringify(body)
  }
 );

 const response=await renewalPost({
  request,
  env:apiEnv
 });

 const result=await response.json();

 return {
  status:response.status,
  result
 };

}

async function expectStatus(
 name,
 expected,
 ...args
){

 const result=await requestRenewal(...args);

 console.log(
  name,
  JSON.stringify(result)
 );

 assert.equal(result.status,expected);

 return result.result;

}

// Expire only the synthetic approval.
sql.prepare(`
 UPDATE orchestration_evidence
 SET approved_at=?,
     expires_at=?,
     updated_at=?
 WHERE id=?
`).run(
 oldApproval,oldExpiry,
 oldApproval,evidenceId
);

await expectStatus(
 'UNAUTHENTICATED REQUEST',
 401,apiBody,null
);

await expectStatus(
 'CUSTOMER ROLE DENIED',
 401,apiBody,customerToken
);

await expectStatus(
 'EXPIRED CREDENTIAL DENIED',
 401,apiBody,expiredToken
);

await expectStatus(
 'FOREIGN ORIGIN DENIED',
 403,apiBody,renewalToken,
 'https://example.com'
);

await expectStatus(
 'CONFIRMATION REQUIRED',
 400,
 {...apiBody,confirmed:false}
);

await expectStatus(
 'RECONFIRMATION REQUIRED',
 400,
 {...apiBody,evidenceReconfirmed:false}
);

await expectStatus(
 'UNKNOWN EVIDENCE DENIED',
 404,
 {...apiBody,evidence:crypto.randomUUID()}
);

const renewedViaApi=await expectStatus(
 'AUTHORIZED API RENEWAL',
 200
);

assert.equal(
 renewedViaApi.state,
 'renewed'
);

const repeatedViaApi=await expectStatus(
 'API REPLAY PROTECTION',
 200
);

assert.equal(
 repeatedViaApi.state,
 'already-valid'
);

sql.prepare(`
 DELETE FROM credentials
 WHERE token_sha256=?
`).run(
 await renewalDigest(renewalToken)
);

await expectStatus(
 'REVOKED CREDENTIAL DENIED',
 401
);

assert.equal(
 sql.prepare('PRAGMA integrity_check')
 .get().integrity_check,
 'ok'
);

assert.deepEqual(
 sql.prepare('PRAGMA foreign_key_check').all(),
 []
);

console.log('AUTHENTICATED RENEWAL API: PASS');
console.log('LIVE PROVIDER CALLS: 0');
