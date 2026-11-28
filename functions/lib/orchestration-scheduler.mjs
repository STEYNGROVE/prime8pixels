import {
  claimTask,
  releaseUnusedLease,
  recoverExpired
} from './orchestration-leases.mjs';

import {
  loadReadyTasks
} from './orchestration-store.mjs';

import {
  handoffTask,
  validateHandoff
} from './orchestration-handoff.mjs';

import {
  reconcileJobs,
  refreshRunState
} from './orchestration-reconcile.mjs';

import {
  acquireSchedulerLock,
  renewSchedulerLock,
  releaseSchedulerLock
} from './orchestration-scheduler-control.mjs';

export const schedulerLimits=Object.freeze({
  runsPerTick:5,
  jobsPerTick:3,
  jobsPerTenantPerTick:1
});

export function schedulerEnabled(env) {
  return Boolean(
    env.ORCHESTRATION_ENABLED==='true' &&
    env.ORCHESTRATION_SCHEDULED==='true' &&
    env.SPECIALISTS_ENABLED==='true' &&
    env.ORCHESTRATION_PAUSED!=='true' &&
    env.STUDIO_DB &&
    env.QUOTA_SECRET
  );
}

export async function orchestrationTick(
  env,
  resolveEvidence,
  now=Math.floor(Date.now()/1000)
) {
  const report={
    state:'disabled',
    inspected:0,
    recovered:0,
    reconciled:0,
    queued:0,
    blocked:0,
    completed:0,
    failed:0,
    outboundEnabled:false,
    financialTransactions:false,
    automaticPublication:false
  };

  if(!schedulerEnabled(env))return report;

  if(typeof resolveEvidence!=='function'){
    throw new Error('Evidence resolver required');
  }

  const db=env.STUDIO_DB;
  const started=Date.now();

  const clock=()=>now+Math.max(
    0,Math.floor((Date.now()-started)/1000)
  );

  const lock=await acquireSchedulerLock(
    db,clock()
  );

  if(!lock){
    report.state='busy';
    return report;
  }

  try {
    report.state='running';

    const runs=await db.prepare(`
      SELECT id,tenant_id,candidate_id,
        workflow_id,language
      FROM orchestration_runs
      WHERE state IN (
        'pending','running','review'
      )
      AND tenant_id NOT LIKE 'qa-certification-%'
      ORDER BY updated_at ASC,id ASC
      LIMIT ?
    `).bind(
      schedulerLimits.runsPerTick
    ).all();

    const recoveredTenants=new Set();
    const queuedTenants=new Set();

    for(const run of runs.results){

      if(!schedulerEnabled(env)){
        report.state='paused';
        return report;
      }

      if(!await renewSchedulerLock(
        db,lock.token,clock()
      )){
        report.state='lease-lost';
        return report;
      }

      report.inspected++;

      const tenant=run.tenant_id;

      if(!recoveredTenants.has(tenant)){
        const recovery=await recoverExpired(
          db,tenant,clock()
        );

        report.recovered+=recovery.recovered;
        recoveredTenants.add(tenant);
      }

      const reconciled=await reconcileJobs(
        db,tenant,run.id,clock()
      );

      report.reconciled+=reconciled.changed;

      const current=await refreshRunState(
        db,tenant,run.id,clock()
      );

      if(!current)continue;

      if(current.state==='completed'){
        report.completed++;
        continue;
      }

      if(current.state==='failed'){
        report.failed++;
        continue;
      }

      if(
        report.queued>=schedulerLimits.jobsPerTick ||
        queuedTenants.has(tenant)
      )continue;

      const ready=await loadReadyTasks(
        db,tenant,run.id,clock(),3
      );

      if(!ready.length)continue;

      const evidence=await resolveEvidence(
        run,ready[0],clock()
      );

      if(!validateHandoff(
        ready[0].specialist,evidence
      )){
        report.blocked++;
        continue;
      }

      if(!schedulerEnabled(env)){
        report.state='paused';
        return report;
      }

      if(!await renewSchedulerLock(
        db,lock.token,clock()
      )){
        report.state='lease-lost';
        return report;
      }

      const task=await claimTask(
        db,tenant,run.id,clock()
      );

      if(!task)continue;

      let queued=false;

      try {
        if(task.id!==ready[0].id){
          report.blocked++;
          continue;
        }

        if(!schedulerEnabled(env)){
          report.state='paused';
          return report;
        }

        const result=await handoffTask(
          env,tenant,run.id,task.id,
          task.lease_token,evidence,
          clock(),lock.token
        );

        if(result.state==='queued'){
          queued=true;
          report.queued++;
          queuedTenants.add(tenant);
        }else{
          report.blocked++;
        }

      }finally{
        if(!queued){
          await releaseUnusedLease(
            db,tenant,task.id,
            task.lease_token,clock()
          );
        }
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
