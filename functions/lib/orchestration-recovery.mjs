export function classifyRecovery(
 task,
 evidence,
 now=Math.floor(Date.now()/1000)
){

 const response=(action,reason,automatic=false)=>({
  action,
  reason,
  automatic,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 if(!task){
  return response('blocked','missing-task');
 }

 if(task.state==='accepted'){
  return response('preserve','accepted-result');
 }

 if(task.state==='cancelled'){
  return response('blocked','cancelled-task');
 }

 if(!evidence){
  return response('review','missing-evidence');
 }

 if(evidence.state==='revoked'){
  return response('review','revoked-approval');
 }

 if(evidence.state!=='approved'){
  return response('review','approval-required');
 }

 if(
  !Number.isSafeInteger(evidence.approved_at) ||
  !Number.isSafeInteger(evidence.expires_at) ||
  !evidence.approved_by ||
  evidence.approved_at>now ||
  evidence.approved_at<now-604800 ||
  evidence.expires_at<=now
 ){
  return response('renew','approval-expired-or-invalid');
 }

 if(
  task.mode==='groq' &&
  evidence.public_consent!==1
 ){
  return response('review','consent-required');
 }

 if(task.state==='review'){
  return response('review','result-acceptance-required');
 }

 if(
  task.state==='leased' &&
  task.lease_until<=now &&
  !task.specialist_job_id
 ){
  return response('recover-lease','expired-lease',true);
 }

 if(task.state==='failed'){

  const transient=new Set([
   'provider-unavailable',
   'provider-timeout',
   'rate-limited',
   'temporary-network-failure'
  ]);

  if(
   transient.has(task.failure) &&
   task.attempts<task.max_attempts
  ){
   return response(
    'retry-review',
    'temporary-failure'
   );
  }

  return response(
   'review',
   'failed-task-requires-operator'
  );
 }

 if(task.state==='pending'){

  if(task.attempts>=task.max_attempts){
   return response('review','attempt-limit');
  }

  if(task.next_attempt_at>now){
   return response('wait','retry-backoff',true);
  }

  return response(
   'scheduler',
   'dependency-validation-required'
  );
 }

 return response('wait','existing-execution');
}
