import {
  specialists,
  robotOwnUrl
} from './specialist-catalog.mjs';

import {
  publicUrl
} from '../api/audit.js';

export function validateHandoff(
  specialist,input
) {
  if (!Object.hasOwn(specialists,specialist)) {
    return null;
  }

  if (!input || typeof input !== 'object') {
    return null;
  }

  const [module,mode] = specialists[specialist];

  const notes = typeof input.notes === 'string'
    ? input.notes.trim() : '';

  const source = input.source
    ? publicUrl(input.source) : null;

  if (input.source && !source) return null;

  if (notes.length > 400 ||
      (notes+'\n'+(source?.href ?? '')).length > 750) {
    return null;
  }

  if (mode === 'audit' && !robotOwnUrl(source)) {
    return null;
  }

  if (mode === 'discovery' &&
      !['food','beauty','accommodation']
        .includes(notes.toLowerCase())) {
    return null;
  }

  if (mode === 'groq') {
    if (input.publicConsent !== true ||
        notes.length < 12) {
      return null;
    }

    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b(?:password|api[_ -]?key|bearer)\s*[:=]/i.test(
      notes+'\n'+(source?.href ?? '')
    )) {
      return null;
    }
  }

  if (specialist === 'competitor_research' &&
      !source) {
    return null;
  }

  return {
    module,
    mode,
    notes,
    source:source?.href ?? null
  };
}

export async function handoffTask(
  env,tenant,runId,taskId,token,input,now,schedulerToken=null) {
  if (env.ORCHESTRATION_ENABLED !== 'true' ||
      env.ORCHESTRATION_PAUSED === 'true' ||
      env.SPECIALISTS_ENABLED !== 'true' ||
      !env.STUDIO_DB ||
      !env.QUOTA_SECRET) {
    return {state:'disabled'};
  }

  const db = env.STUDIO_DB;

  const task = await db.prepare(`
    SELECT t.*,r.workflow_id,r.language
    FROM orchestration_tasks t
    JOIN orchestration_runs r
      ON r.id=t.run_id
      AND r.tenant_id=t.tenant_id
    WHERE t.id=? AND t.tenant_id=?
      AND t.run_id=?
      AND t.state='leased'
      AND t.lease_token=?
      AND t.lease_until>?
      AND t.specialist_job_id IS NULL
      AND r.state IN (
        'pending','running','review'
      )
  `).bind(
    taskId,tenant,runId,token,now
  ).first();

  if (!task) {
    return {state:'lease-unavailable'};
  }

  const evidence = validateHandoff(
    task.specialist,input
  );

  if (!evidence) {
    return {state:'invalid-evidence'};
  }

  if (typeof input.evidenceId !== 'string' ||
      !input.evidenceId ||
      input.evidenceId.length > 100) {
    return {state:'approval-required'};
  }

  const bucket=Math.floor(now/86400)*86400;

  if (
    schedulerToken!==null &&
    (
      typeof schedulerToken!=='string' ||
      !schedulerToken
    )
  ) {
    return {state:'blocked'};
  }

  const jobId = crypto.randomUUID();

  const result = await db.batch([
    db.prepare(`
      INSERT INTO specialist_jobs (
        id,tenant_id,workflow_id,
        specialist,module,state,
        language,notes,source,
        created_at,updated_at
      )
      SELECT ?,t.tenant_id,r.workflow_id,
        t.specialist,?,'queued',
        r.language,?,?,?,?
      FROM orchestration_tasks t
      JOIN orchestration_runs r
        ON r.id=t.run_id
        AND r.tenant_id=t.tenant_id
      JOIN delivery_workflows w
        ON w.id=r.workflow_id
        AND w.tenant_id=r.tenant_id
      WHERE t.id=? AND t.tenant_id=?
        AND t.run_id=?
        AND t.state='leased'
        AND t.lease_token=?
        AND t.lease_until>?
        AND t.specialist_job_id IS NULL
        AND r.state IN (
          'pending','running','review'
        )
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
      AND w.stage IN (
          'qualified','designed','quoted',
          'approved','onboarded','delivery-ready'
        )
        AND EXISTS (
          SELECT 1
          FROM orchestration_evidence e
          WHERE e.id=?
            AND e.tenant_id=t.tenant_id
            AND e.run_id=t.run_id
            AND e.specialist=t.specialist
            AND e.state='approved'
            AND e.approved_by IS NOT NULL
            AND e.approved_at<=?
            AND e.approved_at>=?
            AND e.expires_at>?
            AND e.notes=?
            AND e.source IS ?
            AND e.public_consent=?
        )

        AND (
          ? IS NULL OR (
            EXISTS (
              SELECT 1
              FROM orchestration_scheduler_lock
              WHERE scope='global'
                AND token=?
                AND expires_at>?
            )
            AND COALESCE((
              SELECT used
              FROM orchestration_scheduler_budget
              WHERE scope='global'
                AND bucket=?
            ),0)<12
          )
        )
        AND (
          SELECT COUNT(*)
          FROM specialist_jobs
          WHERE tenant_id=?
            AND created_at>=?
        ) < 24
      RETURNING id
    `).bind(
      jobId,evidence.module,
      evidence.notes,evidence.source,
      now,now,taskId,tenant,runId,
      token,now,
      now,now-7*86400,now,
      input.evidenceId,
      now,now-7*86400,now,
      evidence.notes,evidence.source,
      input.publicConsent===true?1:0,
      schedulerToken,schedulerToken,now,bucket,
      tenant,now-86400
    ),

    db.prepare(`
      UPDATE orchestration_tasks
      SET state='queued',
        specialist_job_id=?,
        lease_token=NULL,
        lease_until=NULL,
        failure=NULL,
        updated_at=?
      WHERE id=? AND tenant_id=?
        AND run_id=?
        AND state='leased'
        AND lease_token=?
        AND EXISTS (
          SELECT 1 FROM specialist_jobs
          WHERE id=? AND tenant_id=?
        )
      RETURNING id
    `).bind(
      jobId,now,taskId,tenant,
      runId,token,jobId,tenant
    ),

    db.prepare(`
      INSERT INTO specialist_events (
        id,job_id,state,actor,occurred_at
      )
      SELECT ?,id,'queued','worker',?
      FROM specialist_jobs
      WHERE id=? AND tenant_id=?
    `).bind(
      crypto.randomUUID(),now,
      jobId,tenant
    ),

    db.prepare(`
      INSERT INTO orchestration_events (
        id,tenant_id,run_id,task_id,
        action,actor,detail,occurred_at
      )
      SELECT ?,tenant_id,run_id,id,
        'queued','orchestrator',?,?
      FROM orchestration_tasks
      WHERE id=? AND tenant_id=?
        AND specialist_job_id=?
    `).bind(
      crypto.randomUUID(),
      'Specialist job linked',
      now,taskId,tenant,jobId
    ),
    db.prepare(`
      INSERT INTO orchestration_scheduler_budget (
        scope,bucket,used
      )
      SELECT 'global',?,1
      WHERE ? IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM orchestration_tasks
          WHERE id=? AND tenant_id=?
            AND specialist_job_id=?
            AND state='queued'
        )
      ON CONFLICT(scope,bucket)
      DO UPDATE SET used=used+1
    `).bind(
      bucket,schedulerToken,
      taskId,tenant,jobId
    )

  ]);

  if (!result[0].results.length) {
    return {state:'blocked'};
  }

  if (!result[1].results.length) {
    throw new Error('Handoff invariant failed');
  }

  return {
    state:'queued',
    jobId,
    taskId,
    outboundEnabled:false
  };
}
