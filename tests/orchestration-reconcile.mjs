import assert from 'node:assert/strict';

import {
  reconcileState
} from '../functions/lib/orchestration-reconcile.mjs';

const task = {
  tenant_id:'tenant1',
  specialist:'business_discovery',
  specialist_job_id:'job1',
  state:'queued'
};

const job = {
  id:'job1',
  tenant_id:'tenant1',
  specialist:'business_discovery',
  state:'running'
};

assert.equal(
  reconcileState(task,job),
  'running'
);

assert.equal(reconcileState(task,{
  ...job,state:'review'
}),'review');

assert.equal(reconcileState(task,{
  ...job,state:'accepted'
}),'accepted');

assert.equal(reconcileState(task,{
  ...job,state:'failed'
}),'failed');

assert.equal(reconcileState(task,{
  ...job,tenant_id:'tenant2'
}),null);

assert.equal(reconcileState(task,{
  ...job,id:'wrong-job'
}),null);

assert.equal(reconcileState(task,{
  ...job,specialist:'copywriting'
}),null);

assert.equal(reconcileState({
  ...task,state:'accepted'
},job),null);

assert.equal(reconcileState({
  ...task,state:'review'
},job),null);

assert.equal(reconcileState(task,{
  ...job,state:'unknown'
}),null);

console.log('JOB STATE MAPPING: PASS');
console.log('CROSS-TENANT REJECTION: PASS');
console.log('JOB ID VALIDATION: PASS');
console.log('SPECIALIST ID VALIDATION: PASS');
console.log('TERMINAL STATE PROTECTION: PASS');
console.log('STATE REGRESSION PROTECTION: PASS');
console.log('RECONCILIATION UNIT TESTS: PASS');
