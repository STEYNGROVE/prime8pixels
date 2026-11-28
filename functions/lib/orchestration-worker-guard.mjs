import {
  specialists
} from './specialist-catalog.mjs';

export async function authorizeSpecialistExecution(
  env,job,now=Math.floor(Date.now()/1000)
) {
  const db = env.STUDIO_DB;

  const link = await db.prepare(`
    SELECT t.id,t.tenant_id,t.run_id,
      t.specialist,r.state AS run_state,
      r.workflow_id
    FROM orchestration_tasks t
    LEFT JOIN orchestration_runs r
      ON r.id=t.run_id
      AND r.tenant_id=t.tenant_id
    WHERE t.specialist_job_id=?
  `).bind(job.id).first();

  if (!link) return true;

  if (env.ORCHESTRATION_ENABLED!=='true' ||
      env.ORCHESTRATION_PAUSED==='true') {
    return false;
  }

  if (link.tenant_id!==job.tenant_id ||
      link.specialist!==job.specialist ||
      link.workflow_id!==job.workflow_id ||
      !['pending','running','review']
        .includes(link.run_state)) {
    return false;
  }

  if (!Object.hasOwn(
    specialists,job.specialist
  )) {
    return false;
  }

  const requiresConsent =
    specialists[job.specialist][1]==='groq';

  const approval = await db.prepare(`
    SELECT e.id
    FROM orchestration_evidence e
    JOIN orchestration_runs r
      ON r.id=e.run_id
      AND r.tenant_id=e.tenant_id
    WHERE e.tenant_id=?
      AND e.run_id=?
      AND e.specialist=?
      AND e.state='approved'
      AND e.approved_by IS NOT NULL
      AND e.approved_at<=?
      AND e.approved_at>=?
      AND e.expires_at>?
      AND e.notes=?
      AND e.source IS ?
      AND (?=0 OR e.public_consent=1)
      AND NOT EXISTS (
        SELECT 1
        FROM orchestration_dependency_ancestry a
        WHERE a.tenant_id=e.tenant_id
          AND a.run_id=e.run_id
          AND a.task_id=?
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
      AND r.state IN (
        'pending','running','review'
      )
  `).bind(
    job.tenant_id,link.run_id,
    job.specialist,now,now-7*86400,
    now,job.notes,job.source??null,
    requiresConsent?1:0,
      link.id,now,now-7*86400,now
  ).first();

  return Boolean(approval);
}
