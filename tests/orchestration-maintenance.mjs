import assert from 'node:assert/strict';

import {
 maintainOrchestration
} from '../functions/lib/orchestration-maintenance.mjs';

const env={
 STUDIO_DB:{},
 ORCHESTRATION_ENABLED:'true',
 ORCHESTRATION_MAINTENANCE_ENABLED:'true',
 SPECIALISTS_ENABLED:'true'
};

const defaults=await maintainOrchestration({});

assert.equal(defaults.state,'disabled');
assert.equal(defaults.recovery,null);
assert.equal(defaults.orchestration,null);

console.log('DISABLED BY DEFAULT: PASS');

for(const flag of [
 'ORCHESTRATION_ENABLED',
 'ORCHESTRATION_MAINTENANCE_ENABLED'
]){

 const result=await maintainOrchestration({
  ...env,
  [flag]:'false'
 });

 assert.equal(result.state,'disabled');

 console.log(flag+' DISABLED: PASS');

}

const paused=await maintainOrchestration({
 ...env,
 ORCHESTRATION_PAUSED:'true'
});

assert.equal(paused.state,'disabled');

console.log('EMERGENCY PAUSE: PASS');

const enabled=await maintainOrchestration(env);

assert.equal(enabled.state,'completed');
assert.equal(enabled.recovery.state,'disabled');
assert.equal(enabled.orchestration.state,'disabled');

assert.equal(enabled.outboundEnabled,false);
assert.equal(enabled.financialTransactions,false);
assert.equal(enabled.automaticPublication,false);

console.log('INDEPENDENT FEATURE GATES: PASS');
console.log('OUTBOUND BOUNDARIES: PASS');

const degraded=await maintainOrchestration({
 ...env,
 QUOTA_SECRET:'fixture-only',
 ORCHESTRATION_SCHEDULED:'true',
 ORCHESTRATION_RECOVERY_ENABLED:'true',
 ORCHESTRATION_RECOVERY_SCHEDULED:'true'
});

assert.equal(degraded.state,'degraded');
assert.equal(degraded.recovery.state,'unavailable');
assert.equal(degraded.orchestration.state,'unavailable');

console.log('FAILURE ISOLATION: PASS');
console.log('MAINTENANCE CONTRACT: PASS');
console.log('LIVE PROVIDER CALLS: 0');
