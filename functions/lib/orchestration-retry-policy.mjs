export const MAX_EXECUTION_RETRIES=2;

export function executionRetryDelay(count){

 if(!Number.isInteger(count) ||
    count<0 ||
    count>=MAX_EXECUTION_RETRIES){
  return null;
 }

 return 60*2**count;
}

export function evaluateExecutionRetry(
 env,
 job,
 task,
 run,
 recovery,
 now=Math.floor(Date.now()/1000)
){

 const response=(eligible,reason,retryAt=null)=>({
  eligible,
  reason,
  retryAt,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 if(
  env.ORCHESTRATION_ENABLED!=='true' ||
  env.ORCHESTRATION_PAUSED==='true' ||
  env.SPECIALISTS_ENABLED!=='true'
 ){
  return response(false,'disabled');
 }

 if(!job || !task || !run){
  return response(false,'missing-record');
 }

 if(
  job.id!==task.specialist_job_id ||
  job.tenant_id!==task.tenant_id ||
  task.tenant_id!==run.tenant_id ||
  task.run_id!==run.id ||
  job.workflow_id!==run.workflow_id ||
  job.specialist!==task.specialist
 ){
  return response(false,'invalid-linkage');
 }

 if(
  !['pending','running','review','failed']
   .includes(run.state)
 ){
  return response(false,'run-unavailable');
 }

 if(
  job.state!=='failed' ||
  !['queued','running','failed']
   .includes(task.state)
 ){
  return response(false,'invalid-state');
 }

 if(job.lease || job.lease_until || job.result){
  return response(false,'execution-not-cleared');
 }

 if(job.failure!=='lease-expired'){
  return response(false,'failure-not-authorized');
 }

 if(recovery && (
  recovery.job_id!==job.id ||
  recovery.task_id!==task.id ||
  recovery.run_id!==run.id ||
  recovery.tenant_id!==run.tenant_id
 )){
  return response(false,'invalid-recovery-link');
 }

 const count=recovery?.retry_count??0;
 const limit=recovery?.max_retries??2;

 if(
  !Number.isInteger(count) ||
  !Number.isInteger(limit) ||
  count<0 ||
  limit<0 ||
  limit>2 ||
  count>=limit
 ){
  return response(false,'retry-limit');
 }

 const delay=executionRetryDelay(count);

 if(delay===null){
  return response(false,'retry-limit');
 }

 if(
  !Number.isSafeInteger(job.updated_at) ||
  job.updated_at>now
 ){
  return response(false,'invalid-failure-time');
 }

 const retryAt=Math.max(
  job.updated_at+delay,
  recovery?.next_retry_at??0
 );

 if(retryAt>now){
  return response(false,'backoff',retryAt);
 }

 return response(
  true,
  'authorization-revalidation-required',
  retryAt
 );
}
