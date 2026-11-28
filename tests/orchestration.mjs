import assert from 'node:assert/strict';

import {
  dependencies,
  validateGraph,
  createPlan,
  readyTasks,
  summarizePlan
} from '../functions/lib/orchestration.mjs';

const plan = createPlan();

assert.equal(plan.length,21);
assert.equal(validateGraph().length,21);

assert.deepEqual(
  readyTasks(plan).map(t => t.specialist),
  ['business_discovery']
);

plan.find(t =>
  t.specialist === 'business_discovery'
).state = 'review';

assert.equal(readyTasks(plan).length,0);

plan.find(t =>
  t.specialist === 'business_discovery'
).state = 'accepted';

assert.deepEqual(
  readyTasks(plan).map(t => t.specialist),
  ['lead_verification']
);

assert.throws(() => validateGraph({
  ...dependencies,
  business_discovery:['customer_support']
}), /Circular dependency/);

assert.throws(() => readyTasks(plan,100));

const full = createPlan();
let executed = 0;

while (executed < full.length) {
  const batch = readyTasks(full,3);

  assert.ok(batch.length > 0);

  for (const task of batch) {
    task.state = 'accepted';
    executed++;
  }
}

const result = summarizePlan(full);

assert.equal(executed,21);
assert.equal(result.complete,true);
assert.equal(result.outboundEnabled,false);
assert.equal(result.financialTransactions,false);
assert.equal(result.automaticPublication,false);

const failed = createPlan();
failed[0].attempts = 3;

assert.equal(readyTasks(failed).length,0);

console.log('SPECIALIST GRAPH: PASS');
console.log('21 SPECIALIST DEPENDENCIES: PASS');
console.log('CYCLE DETECTION: PASS');
console.log('REVIEW GATES: PASS');
console.log('RETRY LIMIT CHECK: PASS');
console.log('FULL SIMULATED WORKFLOW: PASS');
