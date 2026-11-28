import {
  dependencies
} from './orchestration.mjs';

import {
  loadReadyTasks
} from './orchestration-store.mjs';

export const LEASE_SECONDS = 300;

export function retryDelay(attempts) {
  return Math.min(
    3600,
    60 * 2 ** Math.max(0,attempts-1)
  );
}

export async function claimTask(
  db,tenant,runId,now
) {
  const ready = await loadReadyTasks(
    db,tenant,runId,now,3
  );

  for (const task of ready) {
    const token = crypto.randomUUID();

    const parents = dependencies[
      task.specialist
    ];

    const checks = parents.map(() => `
      AND EXISTS (
        SELECT 1 FROM orchestration_authorized_dependencies p
        WHERE p.tenant_id=t.tenant_id
          AND p.run_id=t.run_id
          AND p.specialist=?
          AND p.approved_at<=?
        AND p.approved_at>=?
        AND p.expires_at>?
      )
    `).join(' ');

    const row = await db.prepare(`
      UPDATE orchestration_tasks AS t
      SET state='leased',
        lease_token=?,
        lease_until=?,
        attempts=attempts+1,
        updated_at=?
      WHERE id=? AND tenant_id=?
        AND run_id=?
        AND state='pending'
        AND attempts<max_attempts
        AND next_attempt_at<=?
        AND specialist_job_id IS NULL
        AND EXISTS (
          SELECT 1 FROM orchestration_runs r
          WHERE r.id=t.run_id
            AND r.tenant_id=t.tenant_id
            AND r.state IN (
              'pending','running','review'
            )
        )
        ${checks}
      AND NOT EXISTS (
        SELECT 1
        FROM orchestration_dependency_ancestry a
        WHERE a.tenant_id=t.tenant_id
          AND a.run_id=t.run_id
          AND a.task_id=t.id
          AND NOT EXISTS (
            SELECT 1
            FROM orchestration_authorized_dependencies p
            WHERE p.tenant_id=a.tenant_id
              AND p.run_id=a.run_id
              AND p.specialist=a.ancestor
              AND p.approved_at<=?
              AND p.approved_at>=?
              AND p.expires_at>?
          )
      )
      RETURNING *
    `).bind(
      token,now+LEASE_SECONDS,now,
      task.id,tenant,runId,now,
      ...parents.flatMap(parent=>[parent,now,now-7*86400,now]),now,now-7*86400,now
    ).first();

    if (row) return row;
  }

  return null;
}

export async function renewLease(
  db,tenant,taskId,token,now
) {
  return db.prepare(`
    UPDATE orchestration_tasks
    SET lease_until=?,updated_at=?
    WHERE id=? AND tenant_id=?
      AND lease_token=?
      AND state='leased'
      AND lease_until>?
    RETURNING id,lease_until
  `).bind(
    now+LEASE_SECONDS,now,
    taskId,tenant,token,now
  ).first();
}

export async function failLease(
  db,tenant,taskId,token,now
) {
  return db.prepare(`
    UPDATE orchestration_tasks
    SET state=CASE
          WHEN attempts>=max_attempts
          THEN 'failed'
          ELSE 'pending'
        END,
        failure='execution-failed',
        next_attempt_at=CASE
          WHEN attempts=1 THEN ?+60
          WHEN attempts=2 THEN ?+120
          ELSE ?+240
        END,
        lease_token=NULL,
        lease_until=NULL,
        updated_at=?
    WHERE id=? AND tenant_id=?
      AND lease_token=?
      AND state='leased'
      AND lease_until>?
      AND specialist_job_id IS NULL
    RETURNING id,state,attempts
  `).bind(
    now,now,now,now,
    taskId,tenant,token,now
  ).first();
}

export async function recoverExpired(
  db,tenant,now
) {
  const result = await db.prepare(`
    UPDATE orchestration_tasks
    SET state=CASE
          WHEN attempts>=max_attempts
          THEN 'failed'
          ELSE 'pending'
        END,
        failure='lease-expired',
        next_attempt_at=CASE
          WHEN attempts=1 THEN ?+60
          WHEN attempts=2 THEN ?+120
          ELSE ?+240
        END,
        lease_token=NULL,
        lease_until=NULL,
        updated_at=?
    WHERE tenant_id=?
      AND state='leased'
      AND lease_until<=?
      AND specialist_job_id IS NULL
  `).bind(
    now,now,now,now,tenant,now
  ).run();

  return {
    recovered:result.meta?.changes ?? 0,
    outboundEnabled:false
  };
}

export async function releaseUnusedLease(
  db,tenant,taskId,token,now
) {
  return db.prepare(`
    UPDATE orchestration_tasks
    SET state='pending',
        attempts=MAX(0,attempts-1),
        lease_token=NULL,
        lease_until=NULL,
        updated_at=?
    WHERE id=? AND tenant_id=?
      AND state='leased'
      AND lease_token=?
      AND lease_until>?
      AND specialist_job_id IS NULL
    RETURNING id,state,attempts
  `).bind(
    now,taskId,tenant,token,now
  ).first();
}
