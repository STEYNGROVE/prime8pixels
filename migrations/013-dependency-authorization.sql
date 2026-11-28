
CREATE VIEW orchestration_authorized_dependencies AS
SELECT
 t.id AS task_id,
 t.tenant_id,
 t.run_id,
 t.specialist,
 t.specialist_job_id,
 e.approved_at,
 e.expires_at
FROM orchestration_tasks t
JOIN orchestration_runs r
 ON r.id=t.run_id
 AND r.tenant_id=t.tenant_id
JOIN specialist_jobs j
 ON j.id=t.specialist_job_id
 AND j.tenant_id=t.tenant_id
 AND j.specialist=t.specialist
 AND j.workflow_id=r.workflow_id
JOIN orchestration_evidence e
 ON e.run_id=t.run_id
 AND e.tenant_id=t.tenant_id
 AND e.specialist=t.specialist
WHERE t.state='accepted'
 AND j.state='accepted'
 AND j.result IS NOT NULL
 AND e.state='approved'
 AND e.approved_by IS NOT NULL
 AND e.approved_at IS NOT NULL
 AND e.notes=j.notes
 AND e.source IS j.source
 AND (
  t.mode!='groq'
  OR e.public_consent=1
 );
