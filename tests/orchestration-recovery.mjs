import assert from 'node:assert/strict';

import {
 classifyRecovery
} from '../functions/lib/orchestration-recovery.mjs';

const now=Math.floor(Date.now()/1000);

const task={
 state:'pending',
 mode:'groq',
 attempts:0,
 max_attempts:3,
 next_attempt_at:0
};

const evidence={
 state:'approved',
 approved_by:'synthetic-operator',
 approved_at:now-60,
 expires_at:now+3600,
 public_consent:1
};

const cases=[
 ['VALID PENDING',{}, {},'scheduler'],
 ['ACCEPTED PRESERVED',
  {state:'accepted'}, {},'preserve'],
 ['CANCELLED BLOCKED',
  {state:'cancelled'}, {},'blocked'],
 ['REVOKED APPROVAL',
  {},{state:'revoked'},'review'],
 ['EXPIRED APPROVAL',
  {},{expires_at:now-1},'renew'],
 ['STALE APPROVAL',
  {},{approved_at:now-604801},'renew'],
 ['FUTURE APPROVAL',
  {},{approved_at:now+1},'renew'],
 ['MISSING APPROVER',
  {},{approved_by:null},'renew'],
 ['WITHDRAWN CONSENT',
  {},{public_consent:0},'review'],
 ['UNAPPROVED EVIDENCE',
  {},{state:'review'},'review'],
 ['ATTEMPT LIMIT',
  {attempts:3},{},'review'],
 ['RETRY BACKOFF',
  {next_attempt_at:now+60},{},'wait'],
 ['EXPIRED LEASE',
  {state:'leased',lease_until:now-1},
  {},'recover-lease'],
 ['LINKED LEASE',
  {
   state:'leased',
   lease_until:now-1,
   specialist_job_id:'job1'
  },{},'wait'],
 ['TEMPORARY FAILURE',
  {
   state:'failed',
   failure:'provider-timeout',
   attempts:1
  },{},'retry-review'],
 ['PERMANENT FAILURE',
  {
   state:'failed',
   failure:'authorization-denied'
  },{},'review'],
 ['RESULT REVIEW',
  {state:'review'},{},'review'],
 ['RUNNING JOB',
  {state:'running'},{},'wait']
];

for(const [name,t,e,expected] of cases){

 const result=classifyRecovery(
  {...task,...t},
  {...evidence,...e},
  now
 );

 assert.equal(result.action,expected);
 assert.equal(result.outboundEnabled,false);
 assert.equal(result.financialTransactions,false);
 assert.equal(result.automaticPublication,false);

 console.log(name+': PASS');
}

assert.equal(
 classifyRecovery(task,null,now).action,
 'review'
);

console.log('MISSING EVIDENCE: PASS');

assert.equal(
 classifyRecovery(null,evidence,now).action,
 'blocked'
);

console.log('MISSING TASK: PASS');

console.log('RECOVERY CLASSIFICATION: 20/20 PASS');
console.log('LIVE PROVIDER CALLS: 0');
