import {
 specialists
} from './specialist-catalog.mjs';

import {
 evaluateExecutionRetry
} from './orchestration-retry-policy.mjs';

import {
 classifyExecutionFailure
} from './orchestration-failure-policy.mjs';

const localRecoveryRoles=new Set([
 'business_discovery',
 'lead_verification',
 'opportunity_scoring'
]);

export function authorizeRecoveryPolicy(
 env,
 job,
 task,
 run,
 recovery,
 now=Math.floor(Date.now()/1000)
){

 const response=(authorized,reason)=>({
  authorized,
  reason,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 const eligibility=evaluateExecutionRetry(
  env,job,task,run,recovery,now
 );

 if(!eligibility.eligible){
  return response(false,eligibility.reason);
 }

 if(!Object.hasOwn(
  specialists,job.specialist
 )){
  return response(false,'unknown-specialist');
 }

 const [module,mode]=specialists[job.specialist];

 if(
  task.module!==module ||
  job.module!==module ||
  task.mode!==mode
 ){
  return response(false,'catalogue-mismatch');
 }

 if(mode==='groq'){
  return response(false,'provider-review-required');
 }

 if(mode==='audit'){
  return response(false,'external-audit-review-required');
 }

 if(!localRecoveryRoles.has(job.specialist)){
  return response(false,'role-not-authorized');
 }

 const failure=classifyExecutionFailure(
  job.failure,'deterministic'
 );

 if(!failure.automatic){
  return response(false,'failure-not-authorized');
 }

 return response(
  true,
  'database-authorization-required'
 );

}
