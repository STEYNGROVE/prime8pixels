import assert from 'node:assert/strict';

import {
  schedulerEnabled,
  schedulerLimits,
  orchestrationTick
} from '../functions/lib/orchestration-scheduler.mjs';

const env = {
  ORCHESTRATION_ENABLED:'true',
  ORCHESTRATION_SCHEDULED:'true',
  SPECIALISTS_ENABLED:'true',
  STUDIO_DB:{},
  QUOTA_SECRET:'test-only'
};

assert.equal(schedulerEnabled(env),true);

assert.equal(schedulerEnabled({
  ...env,ORCHESTRATION_PAUSED:'true'
}),false);

assert.equal(schedulerEnabled({
  ...env,ORCHESTRATION_ENABLED:'false'
}),false);

assert.equal(schedulerEnabled({
  ...env,ORCHESTRATION_SCHEDULED:'false'
}),false);

assert.equal(schedulerEnabled({
  ...env,SPECIALISTS_ENABLED:'false'
}),false);

assert.equal(schedulerEnabled({
  ...env,QUOTA_SECRET:null
}),false);

assert.equal(schedulerLimits.runsPerTick,5);
assert.equal(schedulerLimits.jobsPerTick,3);
assert.equal(schedulerLimits.jobsPerTenantPerTick,1);

const disabled = await orchestrationTick({});

assert.equal(disabled.state,'disabled');
assert.equal(disabled.queued,0);
assert.equal(disabled.outboundEnabled,false);
assert.equal(disabled.financialTransactions,false);
assert.equal(disabled.automaticPublication,false);

await assert.rejects(
  orchestrationTick(env,null),
  /Evidence resolver required/
);

console.log('SCHEDULER FEATURE FLAGS: PASS');
console.log('EMERGENCY PAUSE FLAG: PASS');
console.log('EXECUTION LIMIT CONFIGURATION: PASS');
console.log('EVIDENCE RESOLVER REQUIREMENT: PASS');
console.log('DISABLED EXECUTION: PASS');
console.log('OUTBOUND RESTRICTIONS: PASS');
console.log('SCHEDULER UNIT TESTS: PASS');
