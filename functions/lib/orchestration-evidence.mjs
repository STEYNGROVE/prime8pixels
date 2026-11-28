import {
  validateHandoff
} from './orchestration-handoff.mjs';

export const EVIDENCE_MAX_AGE = 7*86400;

export async function resolveApprovedEvidence(
  db,run,task,now=Math.floor(Date.now()/1000)
) {
  if (!run?.id ||
      !run?.tenant_id ||
      !task?.specialist) {
    return null;
  }

  const row = await db.prepare(`
    SELECT e.*
    FROM orchestration_evidence e
    JOIN orchestration_tasks t
      ON t.run_id=e.run_id
      AND t.tenant_id=e.tenant_id
      AND t.specialist=e.specialist
    JOIN orchestration_runs r
      ON r.id=e.run_id
      AND r.tenant_id=e.tenant_id
    WHERE e.tenant_id=?
      AND e.run_id=?
      AND e.specialist=?
      AND t.id=?
      AND t.state IN ('pending','leased')
      AND e.state='approved'
      AND e.approved_by IS NOT NULL
      AND e.approved_at<=?
      AND e.approved_at>=?
      AND e.expires_at>?
      AND r.state IN (
        'pending','running','review'
      )
  `).bind(
    run.tenant_id,
    run.id,
    task.specialist,
    task.id,
    now,
    now-EVIDENCE_MAX_AGE,
    now
  ).first();

  if (!row) return null;

  const evidence = {
    notes:row.notes,
    source:row.source,
    publicConsent:row.public_consent===1
  };

  if (!validateHandoff(
    task.specialist,evidence
  )) {
    return null;
  }

  return {
    ...evidence,
    evidenceId:row.id,
    approvedAt:row.approved_at
  };
}

export function approvedEvidenceResolver(db) {
  return (run,task) =>
    resolveApprovedEvidence(db,run,task);
}
