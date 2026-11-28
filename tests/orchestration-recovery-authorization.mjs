import assert from 'node:assert/strict';

import {
 specialists
} from '../functions/lib/specialist-catalog.mjs';

import {
 authorizeRecoveryPolicy
} from '../functions/lib/orchestration-recovery-authorization.mjs';

const now=Math.floor(Date.now()/1000);

const env={
 ORCHESTRATION_ENABLED:'true',
 SPECIALISTS_ENABLED:'true'
};

const allowed=new Set([
 'business_discovery',
 'lead_verification',
 'opportunity_scoring'
]);

let count=0;

for(const [specialist,definition]
 of Object.entries(specialists)){

 const [module,mode]=definition;

 const job={
  id:'job1',
  tenant_id:'tenant1',
  workflow_id:'workflow1',
  specialist,
  module,
  state:'failed',
  failure:'lease-expired',
  updated_at:now-180,
  result:null,
  lease:null,
  lease_until:null
 };

 const task={
  id:'task1',
  tenant_id:'tenant1',
  run_id:'run1',
  specialist_job_id:'job1',
  specialist,
  module,
  mode,
  state:'failed'
 };

 const run={
  id:'run1',
  tenant_id:'tenant1',
  workflow_id:'workflow1',
  state:'failed'
 };

 const result=authorizeRecoveryPolicy(
  env,job,task,run,null,now
 );

 const expected=
  allowed.has(specialist) &&
  mode!=='groq' &&
  mode!=='audit';

 assert.equal(result.authorized,expected);
 assert.equal(result.outboundEnabled,false);
 assert.equal(result.financialTransactions,false);
 assert.equal(result.automaticPublication,false);

 const mismatch=authorizeRecoveryPolicy(
  env,job,
  {...task,mode:'invalid-mode'},
  run,null,now
 );

 assert.equal(mismatch.authorized,false);

 const paused=authorizeRecoveryPolicy(
  {...env,ORCHESTRATION_PAUSED:'true'},
  job,task,run,null,now
 );

 assert.equal(paused.authorized,false);

 console.log(
  specialist+' | '+mode+' | '+
  (result.authorized?'RECOVERY ELIGIBLE':'BLOCKED')+
  ' | PASS'
 );

 count++;

}

assert.equal(count,21);

console.log('CATALOGUE AUTHORIZATION: 21/21 PASS');
console.log('MODE MISMATCH PROTECTION: PASS');
console.log('EMERGENCY PAUSE PROTECTION: PASS');
console.log('LIVE PROVIDER CALLS: 0');
