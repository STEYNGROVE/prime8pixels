export const jobStates = Object.freeze({
  queued:'queued',
  running:'running',
  review:'review',
  accepted:'accepted',
  failed:'failed',
  cancelled:'cancelled'
});

export function reconcileState(task,job) {
  if (!task || !job) return null;

  if (task.specialist_job_id !== job.id ||
      task.tenant_id !== job.tenant_id ||
      task.specialist !== job.specialist) {
    return null;
  }

  if (!Object.hasOwn(jobStates,job.state)) {
    return null;
  }

  if (['accepted','failed','cancelled']
    .includes(task.state)) {
    return null;
  }

  if (!['queued','running','review']
    .includes(task.state)) {
    return null;
  }

  if (task.state === job.state) return null;

  const allowed = {
    queued:[
      'running','review','accepted',
      'failed','cancelled'
    ],
    running:[
      'review','accepted','failed'
    ],
    review:['accepted']
  };

  if (!allowed[task.state]?.includes(job.state)) {
    return null;
  }

  return jobStates[job.state];
}

export async function reconcileJobs(
  db,tenant,runId,now
) {
  const rows = await db.prepare(`
    SELECT
      t.id AS task_id,
      t.tenant_id,
      t.specialist,
      t.state AS task_state,
      t.specialist_job_id,
      j.id AS job_id,
      j.tenant_id AS job_tenant,
      j.specialist AS job_specialist,
      j.state AS job_state,
      j.failure AS job_failure
    FROM orchestration_tasks t
    JOIN specialist_jobs j
      ON j.id=t.specialist_job_id
      AND j.tenant_id=t.tenant_id
      AND j.specialist=t.specialist
    JOIN orchestration_runs r
      ON r.id=t.run_id
      AND r.tenant_id=t.tenant_id
      AND r.workflow_id=j.workflow_id
    WHERE t.tenant_id=?
      AND t.run_id=?
      AND t.state IN (
        'queued','running','review'
      )
    LIMIT 21
  `).bind(tenant,runId).all();

  let changed = 0;

  for (const row of rows.results) {
    const state = reconcileState({
      tenant_id:row.tenant_id,
      specialist:row.specialist,
      state:row.task_state,
      specialist_job_id:row.specialist_job_id
    },{
      id:row.job_id,
      tenant_id:row.job_tenant,
      specialist:row.job_specialist,
      state:row.job_state
    });

    if (!state) continue;

    const result = await db.batch([
      db.prepare(`
        UPDATE orchestration_tasks
        SET state=?,failure=?,updated_at=?,
          lease_token=NULL,lease_until=NULL
        WHERE id=? AND tenant_id=?
          AND run_id=? AND state=?
          AND specialist_job_id=?
          AND EXISTS (
            SELECT 1 FROM specialist_jobs j
            WHERE j.id=?
              AND j.tenant_id=?
              AND j.state=?
          )
          AND (
            ?!='accepted'
            OR EXISTS (
              SELECT 1
              FROM orchestration_runs r
              JOIN specialist_jobs j
                ON j.id=orchestration_tasks.specialist_job_id
                AND j.tenant_id=r.tenant_id
                AND j.workflow_id=r.workflow_id
              JOIN orchestration_evidence e
                ON e.run_id=r.id
                AND e.tenant_id=r.tenant_id
                AND e.specialist=j.specialist
              WHERE r.id=orchestration_tasks.run_id
                AND r.tenant_id=orchestration_tasks.tenant_id
                AND r.state IN ('pending','running','review')
                AND j.specialist=orchestration_tasks.specialist
                AND j.state='accepted'
                AND j.result IS NOT NULL
                AND e.state='approved'
                AND e.approved_by IS NOT NULL
                AND e.approved_at<=?
                AND e.approved_at>=?
                AND e.expires_at>?
                AND e.notes=j.notes
                AND e.source IS j.source
                AND (
                  orchestration_tasks.mode!='groq'
                  OR e.public_consent=1
                )
    AND NOT EXISTS (
      SELECT 1
      FROM orchestration_dependency_ancestry a
      WHERE a.tenant_id=orchestration_tasks.tenant_id
        AND a.run_id=orchestration_tasks.run_id
        AND a.task_id=orchestration_tasks.id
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

            )
          )
        RETURNING id
      `).bind(
        state,
        state==='failed'
          ? 'specialist-job-failed' : null,
        now,row.task_id,tenant,runId,
        row.task_state,row.job_id,
        row.job_id,tenant,state,
        state,now,now-7*86400,now,now,now-7*86400,now
      ),

      db.prepare(`
        INSERT INTO orchestration_events (
          id,tenant_id,run_id,task_id,
          action,actor,detail,occurred_at
        )
        SELECT ?,?,?,?,?,
          'reconciler',?,?
        WHERE changes()=1
      `).bind(
        crypto.randomUUID(),
        tenant,runId,row.task_id,
        state,'Specialist state synchronized',
        now
      )
    ]);

    changed += result[0].results.length;
  }

  return {
    changed,
    outboundEnabled:false
  };
}

export async function refreshRunState(
  db,tenant,runId,now
) {
  return db.prepare(`
    UPDATE orchestration_runs AS r
    SET state=CASE
      WHEN EXISTS (
 SELECT 1
 FROM orchestration_completion_candidates c
 WHERE c.run_id=r.id
 AND c.tenant_id=r.tenant_id
)
AND (
 SELECT COUNT(DISTINCT d.specialist)
 FROM orchestration_authorized_dependencies d
 WHERE d.run_id=r.id
 AND d.tenant_id=r.tenant_id
 AND d.approved_at<=unixepoch()
 AND d.approved_at>=unixepoch()-604800
 AND d.expires_at>unixepoch()
)=21 THEN 'completed'

      WHEN EXISTS (
        SELECT 1 FROM orchestration_tasks t
        WHERE t.run_id=r.id
          AND t.tenant_id=r.tenant_id
          AND t.state IN ('failed','cancelled')
      ) THEN 'failed'

      WHEN EXISTS (
        SELECT 1 FROM orchestration_tasks t
        WHERE t.run_id=r.id
          AND t.tenant_id=r.tenant_id
          AND t.state='review'
      ) THEN 'review'

      ELSE 'running'
    END,
    updated_at=?
    WHERE id=? AND tenant_id=?
      AND state IN (
        'pending','running','review'
      )
    RETURNING id,state
  `).bind(now,runId,tenant).first();
}
