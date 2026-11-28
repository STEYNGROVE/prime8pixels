import {
 authorizeRecoveryPolicy
} from './orchestration-recovery-authorization.mjs';

export function recoveryEnabled(env){

 return Boolean(
  env.STUDIO_DB &&
  env.ORCHESTRATION_ENABLED==='true' &&
  env.SPECIALISTS_ENABLED==='true' &&
  env.ORCHESTRATION_RECOVERY_ENABLED==='true' &&
  env.ORCHESTRATION_PAUSED!=='true'
 );

}

export async function recoverExecution(
 env,tenant,jobId,schedulerToken=null
){

 const response=(state,reason)=>({
  state,
  reason,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 if(!recoveryEnabled(env)){
  return response('disabled','feature-gate');
 }

 if(
  typeof tenant!=='string' ||
  !tenant ||
  typeof jobId!=='string' ||
  !jobId
 ){
  return response('blocked','invalid-identity');
 }

 const db=env.STUDIO_DB;
 const now=Math.floor(Date.now()/1000);

 try{

  const job=await db.prepare(`
   SELECT *
   FROM specialist_jobs
   WHERE id=? AND tenant_id=?
  `).bind(jobId,tenant).first();

  if(!job){
   return response('blocked','job-not-found');
  }

  const task=await db.prepare(`
   SELECT *
   FROM orchestration_tasks
   WHERE specialist_job_id=?
   AND tenant_id=?
  `).bind(jobId,tenant).first();

  if(!task){
   return response('blocked','task-not-found');
  }

  const run=await db.prepare(`
   SELECT *
   FROM orchestration_runs
   WHERE id=? AND tenant_id=?
  `).bind(task.run_id,tenant).first();

  const recovery=await db.prepare(`
   SELECT *
   FROM orchestration_execution_recovery
   WHERE job_id=? AND tenant_id=?
  `).bind(jobId,tenant).first();

  const policy=authorizeRecoveryPolicy(
   env,job,task,run,recovery,now
  );

  if(!policy.authorized){
   return response('blocked',policy.reason);
  }

  if(!recoveryEnabled(env)){
   return response('disabled','feature-gate');
  }

  const statements=[];

  if(!recovery){

   statements.push(
    db.prepare(`
     INSERT INTO
      orchestration_execution_recovery (
       job_id,tenant_id,run_id,task_id,
       created_at,updated_at
      )
     VALUES (?,?,?,?,?,?)
    `).bind(
     jobId,tenant,run.id,task.id,now,now
    )
   );

  }

  statements.push(
   db.prepare(`
    UPDATE orchestration_execution_recovery

    SET retry_count=retry_count+1,
        last_failure='lease-expired',
        updated_at=unixepoch()

    WHERE job_id=?
     AND tenant_id=?
     AND run_id=?
     AND task_id=?
     AND retry_count=?
     AND retry_count<max_retries

     AND (
      ? IS NULL
      OR EXISTS (
       SELECT 1
       FROM orchestration_scheduler_lock

       WHERE scope='global'
        AND token=?
        AND expires_at>unixepoch()
      )
     )

    RETURNING retry_count
   `).bind(
    jobId,
    tenant,
    run.id,
    task.id,
    recovery?.retry_count??0,
    schedulerToken,
    schedulerToken
   )
  );

  const results=await db.batch(statements);

  const result=results.at(-1)?.results?.[0];

  if(!result){
   return response('blocked','state-conflict');
  }

  return {
   ...response('requeued','recovery-authorized'),
   jobId,
   retryCount:result.retry_count
  };

 }catch{

  return response(
   'blocked',
   'transaction-rejected'
  );

 }

}
