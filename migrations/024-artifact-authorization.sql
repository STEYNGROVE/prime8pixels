CREATE TRIGGER IF NOT EXISTS website_artifact_authorization
BEFORE INSERT ON website_artifacts
WHEN NOT EXISTS (
 SELECT 1
 FROM orchestration_completion_candidates c
 JOIN orchestration_runs r
 ON r.id=c.run_id
 AND r.tenant_id=c.tenant_id
 WHERE r.id=NEW.run_id
 AND r.tenant_id=NEW.tenant_id
 AND r.state='completed'
 AND (
  SELECT COUNT(DISTINCT d.specialist)
  FROM orchestration_authorized_dependencies d
  WHERE d.tenant_id=NEW.tenant_id
  AND d.run_id=NEW.run_id
  AND d.approved_at<=unixepoch()
  AND d.approved_at>=unixepoch()-604800
  AND d.expires_at>unixepoch()
 )=21
)
BEGIN
 SELECT RAISE(ABORT,'fresh specialist authorization required');
END;

CREATE TRIGGER IF NOT EXISTS website_artifact_delete_guard
BEFORE DELETE ON website_artifacts
BEGIN
 SELECT RAISE(ABORT,'artifact deletion denied');
END;
