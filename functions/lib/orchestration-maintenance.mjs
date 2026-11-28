import {
 orchestrationTick
} from './orchestration-scheduler.mjs';

import {
 resolveApprovedEvidence
} from './orchestration-evidence.mjs';

import {
 recoveryTick
} from './orchestration-recovery-scheduler.mjs';

export async function maintainOrchestration(env){

 const report={
  state:'disabled',
  recovery:null,
  orchestration:null,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 };

 if(
  env.ORCHESTRATION_ENABLED!=='true' ||
  env.ORCHESTRATION_MAINTENANCE_ENABLED!=='true' ||
  env.ORCHESTRATION_PAUSED==='true' ||
  !env.STUDIO_DB
 ){
  return report;
 }

 report.state='running';

 try{

  report.recovery=await recoveryTick(env);

 }catch{

  report.recovery={
   state:'unavailable'
  };

 }

 if(env.ORCHESTRATION_PAUSED==='true'){

  report.state='paused';
  return report;

 }

 try{

  report.orchestration=await orchestrationTick(
   env,
   (run,task,now)=>resolveApprovedEvidence(
    env.STUDIO_DB,
    run,
    task,
    now
   )
  );

 }catch{

  report.orchestration={
   state:'unavailable'
  };

 }

 const unhealthy=new Set([
  'unavailable',
  'lease-lost',
  'paused'
 ]);

 report.state=(
  unhealthy.has(report.recovery?.state) ||
  unhealthy.has(report.orchestration?.state)
 )?'degraded':'completed';

 return report;

}
