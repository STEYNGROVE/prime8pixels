import assert from 'node:assert/strict';

import {
 evaluateExecutionRetry,
 executionRetryDelay
} from '../functions/lib/orchestration-retry-policy.mjs';

const now=Math.floor(Date.now()/1000);

const env={
 ORCHESTRATION_ENABLED:'true',
 SPECIALISTS_ENABLED:'true'
};

const job={
 id:'job1',
 tenant_id:'tenant1',
 workflow_id:'workflow1',
 specialist:'copywriting',
 state:'failed',
 failure:'lease-expired',
 updated_at:now-180,
 lease:null,
 lease_until:null,
 result:null
};

const task={
 id:'task1',
 tenant_id:'tenant1',
 run_id:'run1',
 specialist:'copywriting',
 specialist_job_id:'job1',
 state:'failed'
};

const run={
 id:'run1',
 tenant_id:'tenant1',
 workflow_id:'workflow1',
 state:'failed'
};

const recovery={
 job_id:'job1',
 task_id:'task1',
 run_id:'run1',
 tenant_id:'tenant1',
 retry_count:0,
 max_retries:2,
 next_retry_at:0
};

const cases=[
 ['ELIGIBLE EXPIRED LEASE',{},true],
 ['EMERGENCY PAUSE',{
  env:{ORCHESTRATION_PAUSED:'true'}
 },false],
 ['DISABLED SPECIALISTS',{
  env:{SPECIALISTS_ENABLED:'false'}
 },false],
 ['WRONG TENANT',{
  job:{tenant_id:'other'}
 },false],
 ['WRONG WORKFLOW',{
  job:{workflow_id:'other'}
 },false],
 ['WRONG SPECIALIST',{
  job:{specialist:'copywriting-other'}
 },false],
 ['WRONG JOB',{
  task:{specialist_job_id:'other'}
 },false],
 ['COMPLETED RUN',{
  run:{state:'completed'}
 },false],
 ['CANCELLED RUN',{
  run:{state:'cancelled'}
 },false],
 ['PAUSED RUN',{
  run:{state:'paused'}
 },false],
 ['ACCEPTED TASK',{
  task:{state:'accepted'}
 },false],
 ['ACTIVE JOB',{
  job:{state:'running'}
 },false],
 ['ACTIVE LEASE',{
  job:{lease:'active'}
 },false],
 ['PRESERVE RESULT',{
  job:{result:'existing-result'}
 },false],
 ['UNKNOWN FAILURE',{
  job:{failure:'execution-failed'}
 },false],
 ['AUTHORIZATION FAILURE',{
  job:{failure:'authorization-or-lease-changed'}
 },false],
 ['RETRY LIMIT',{
  recovery:{retry_count:2}
 },false],
 ['BACKOFF',{
  job:{updated_at:now-10}
 },false],
 ['FUTURE FAILURE TIME',{
  job:{updated_at:now+10}
 },false],
 ['RECOVERY LINK MISMATCH',{
  recovery:{task_id:'other'}
 },false],
 ['SECOND RETRY',{
  recovery:{retry_count:1}
 },true],
 ['SCHEDULED WAIT',{
  recovery:{next_retry_at:now+60}
 },false]
];

for(const [name,patch,expected] of cases){

 const result=evaluateExecutionRetry(
  {...env,...patch.env},
  {...job,...patch.job},
  {...task,...patch.task},
  {...run,...patch.run},
  {...recovery,...patch.recovery},
  now
 );

 assert.equal(result.eligible,expected);
 assert.equal(result.outboundEnabled,false);
 assert.equal(result.financialTransactions,false);
 assert.equal(result.automaticPublication,false);

 console.log(name+': PASS');
}

assert.equal(executionRetryDelay(0),60);
assert.equal(executionRetryDelay(1),120);
assert.equal(executionRetryDelay(2),null);

console.log('RETRY DELAYS: PASS');
console.log('RECOVERY POLICY: 22/22 PASS');
console.log('LIVE PROVIDER CALLS: 0');
