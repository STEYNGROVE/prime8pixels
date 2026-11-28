import {
  claimTask,
  failLease,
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

export const schedulerLimits = Object.freeze({
  runsPerTick:5,
  jobsPerTick:3,
  jobsPerTenantPerTick:1
});

export function schedulerEnabled(env) {
  return Boolean(
    env.ORCHESTRATION_ENABLED === 'true' &&
    env.ORCHESTRATION_SCHEDULED === 'true' &&
    env.SPECIALISTS_ENABLED === 'true' &&
    env.ORCHESTRATION_PAUSED !== 'true' &&
    env.STUDIO_DB &&
    env.QUOTA_SECRET
  );
}

export async function orchestrationTick(
  env,resolveEvidence,now=Math.floor(Date.now()/1000)
) {
  const report = {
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

  if (!schedulerEnabled(env)) return report;

  if (typeof resolveEvidence !== 'function') {
    throw new Error('Evidence resolver required');
  }

  const db = env.STUDIO_DB;

  report.state = 'running';

  const runs = await db.prepare(`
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

  const recoveredTenants = new Set();
  const queuedTenants = new Set();

  for (const run of runs.results) {
    report.inspected++;

    const tenant = run.tenant_id;

    if (!recoveredTenants.has(tenant)) {
      const recovery = await recoverExpired(
        db,tenant,now
      );

      report.recovered += recovery.recovered;
      recoveredTenants.add(tenant);
    }

    const reconciled = await reconcileJobs(
      db,tenant,run.id,now
    );

    report.reconciled += reconciled.changed;

    const current = await refreshRunState(
      db,tenant,run.id,now
    );

    if (!current) continue;

    if (current.state === 'completed') {
      report.completed++;
      continue;
    }

    if (current.state === 'failed') {
      report.failed++;
      continue;
    }

    if (report.queued >=
        schedulerLimits.jobsPerTick ||
        queuedTenants.has(tenant)) {
      continue;
    }

    const ready = await loadReadyTasks(
      db,tenant,run.id,now,3
    );

    if (!ready.length) continue;

    const evidence = await resolveEvidence(
      run,ready[0]
    );

    if (!validateHandoff(
      ready[0].specialist,evidence
    )) {
      report.blocked++;
      continue;
    }

    const task = await claimTask(
      db,tenant,run.id,now
    );

    if (!task) continue;

    if (task.id !== ready[0].id) {
      await failLease(
        db,tenant,task.id,
        task.lease_token,now
      );

      report.blocked++;
      continue;
    }

    const result = await handoffTask(
      env,tenant,run.id,task.id,
      task.lease_token,evidence,now
    );

    if (result.state === 'queued') {
      report.queued++;
      queuedTenants.add(tenant);
    } else {
      await failLease(
        db,tenant,task.id,
        task.lease_token,now
      );

      report.blocked++;
    }
  }

  report.state = 'completed';

  return report;
}
