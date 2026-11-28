import assert from 'node:assert/strict';

import {
 classifyExecutionFailure
} from '../functions/lib/orchestration-failure-policy.mjs';

const cases=[
 ['lease-expired','deterministic','retry',true],
 ['lease-expired','groq','execution-review',false],
 ['lease-expired',null,'execution-review',false],
 ['provider-quota','groq','quota-wait',false],
 ['provider-unavailable','groq','provider-review',false],
 ['snapshot-unavailable','deterministic','refresh-source',false],
 ['workflow-not-qualified','deterministic','qualification-required',false],
 ['workflow-not-verified','deterministic','verification-required',false],
 ['orchestration-approval-denied','groq','authorization-review',false],
 ['authorization-or-lease-changed','groq','authorization-review',false],
 ['source-denied','deterministic','blocked',false],
 ['category-denied','deterministic','blocked',false],
 ['execution-failed','groq','manual-investigation',false],
 ['unknown','groq','manual-investigation',false],
 [null,'groq','manual-investigation',false]
];

for(const [failure,mode,action,automatic] of cases){

 const result=classifyExecutionFailure(
  failure,mode
 );

 assert.equal(result.action,action);
 assert.equal(result.automatic,automatic);
 assert.equal(result.outboundEnabled,false);
 assert.equal(result.financialTransactions,false);
 assert.equal(result.automaticPublication,false);

 console.log(
  String(failure)+' / '+mode+': PASS'
 );

}

console.log('FAILURE CLASSIFICATION: 15/15 PASS');
