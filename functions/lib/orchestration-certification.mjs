import { certificationActive } from './specialist-catalog.mjs';
import { loadReadyTasks } from './orchestration-store.mjs';
import { claimTask, releaseUnusedLease } from './orchestration-leases.mjs';
import { resolveApprovedEvidence } from './orchestration-evidence.mjs';
import { handoffTask } from './orchestration-handoff.mjs';
import { reconcileJobs, refreshRunState } from './orchestration-reconcile.mjs';
import { acquireSchedulerLock, releaseSchedulerLock } from './orchestration-scheduler-control.mjs';

export async function prepareCertificationTask(env,tenant,runId,now) {
 if (!certificationActive(env,tenant,now) || env.ORCHESTRATION_PAUSED==='true' || env.SPECIALISTS_ENABLED!=='true') {
  return {state:'disabled'};
 }
 const db=env.STUDIO_DB;
 const lock=await acquireSchedulerLock(db,now);
 if (!lock) return {state:'busy'};
 try {
  await reconcileJobs(db,tenant,runId,now);
  const run=await refreshRunState(db,tenant,runId,now) ?? await db.prepare(
   'SELECT state FROM orchestration_runs WHERE tenant_id=? AND id=?'
  ).bind(tenant,runId).first();
  if (!run || !['pending','running','review'].includes(run.state)) return {state:run?.state ?? 'unavailable'};
  const outstanding=await db.prepare(`
   SELECT id FROM orchestration_tasks WHERE tenant_id=? AND run_id=?
   AND state IN ('leased','queued','running','review') LIMIT 1
  `).bind(tenant,runId).first();
  if (outstanding) return {state:'awaiting-review'};
  const [next]=await loadReadyTasks(db,tenant,runId,now,1);
  if (!next) return {state:'blocked'};
  const evidence=await resolveApprovedEvidence(db,{id:runId,tenant_id:tenant},next,now);
  if (!evidence) return {state:'pending-evidence',specialist:next.specialist};
  const task=await claimTask(db,tenant,runId,now);
  if (!task) return {state:'busy'};
  let queued=false;
  try {
   if (task.id!==next.id) return {state:'busy'};
   const result=await handoffTask(env,tenant,runId,task.id,task.lease_token,evidence,now);
   queued=result.state==='queued';
   return {...result,specialist:task.specialist};
  } finally {
   if (!queued) await releaseUnusedLease(db,tenant,task.id,task.lease_token,now);
  }
 } finally {
  await releaseSchedulerLock(db,lock.token);
 }
}
