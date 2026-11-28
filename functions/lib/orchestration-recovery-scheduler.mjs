import {
 recoveryEnabled,
 recoverExecution
} from './orchestration-recovery-controller.mjs';

import {
 acquireSchedulerLock,
 renewSchedulerLock,
 releaseSchedulerLock
} from './orchestration-scheduler-control.mjs';

export const recoveryLimits=Object.freeze({
 inspectedPerTick:12,
 recoveredPerTick:2,
 recoveredPerTenant:1,
 recoveredPerDay:6
});

export async function recoveryTick(env){

 const report={
  state:'disabled',
  inspected:0,
  recovered:0,
  blocked:0,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 };

 const enabled=()=>(
  recoveryEnabled(env) &&
  env.ORCHESTRATION_RECOVERY_SCHEDULED==='true'
 );

 if(!enabled()){
  return report;
 }

 const db=env.STUDIO_DB;

 const clock=()=>Math.floor(Date.now()/1000);

 const lock=await acquireSchedulerLock(
  db,clock()
 );

 if(!lock){
  report.state='busy';
  return report;
 }

 try{

  report.state='running';

  const rows=await db.prepare(`
   SELECT j.id,j.tenant_id

   FROM specialist_jobs j

   JOIN orchestration_tasks t
    ON t.specialist_job_id=j.id
    AND t.tenant_id=j.tenant_id

   JOIN orchestration_runs r
    ON r.id=t.run_id
    AND r.tenant_id=t.tenant_id

   LEFT JOIN orchestration_execution_recovery c
    ON c.job_id=j.id

   WHERE j.state='failed'
    AND j.failure='lease-expired'
    AND j.result IS NULL
    AND j.lease IS NULL
    AND j.lease_until IS NULL

    AND j.tenant_id NOT LIKE 'qa-certification-%'

    AND t.specialist IN (
     'business_discovery',
     'lead_verification',
     'opportunity_scoring'
    )

    AND t.mode NOT IN ('groq','audit')

    AND t.state IN (
     'queued','running','failed'
    )

    AND r.state IN (
     'pending','running','review','failed'
    )

    AND COALESCE(c.retry_count,0)
     < COALESCE(c.max_retries,2)

    AND COALESCE(c.next_retry_at,0)<=?

    AND j.updated_at+
     CASE COALESCE(c.retry_count,0)
      WHEN 0 THEN 60
      ELSE 120
     END <=?

   ORDER BY j.updated_at,j.id

   LIMIT 12
  `).bind(clock(),clock()).all();

  const tenants=new Set();

  for(const row of rows.results??[]){

   if(!enabled()){
    report.state='paused';
    return report;
   }

   if(
    report.recovered>=
    recoveryLimits.recoveredPerTick
   ){
    break;
   }

   if(tenants.has(row.tenant_id)){
    continue;
   }

   const renewed=await renewSchedulerLock(
    db,lock.token,clock()
   );

   if(!renewed){
    report.state='lease-lost';
    return report;
   }

   const bucket=Math.floor(
    clock()/86400
   )*86400;

   const budget=await db.prepare(`
    SELECT used
    FROM orchestration_recovery_budget
    WHERE bucket=?
   `).bind(bucket).first();

   if(
    (budget?.used??0)>=
    recoveryLimits.recoveredPerDay
   ){
    report.state='budget-exhausted';
    return report;
   }

   report.inspected++;

   const result=await recoverExecution(
    env,row.tenant_id,row.id,lock.token
   );

   if(result.state==='requeued'){

    report.recovered++;
    tenants.add(row.tenant_id);

   }else{

    report.blocked++;

   }

  }

  report.state='completed';

  return report;

 }finally{

  await releaseSchedulerLock(
   db,lock.token
  );

 }

}
