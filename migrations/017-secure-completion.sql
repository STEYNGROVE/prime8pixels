CREATE VIEW orchestration_completion_candidates AS

SELECT
 r.id AS run_id,
 r.tenant_id

FROM orchestration_runs r

WHERE

 (
  SELECT COUNT(*)
  FROM orchestration_tasks t
  WHERE t.run_id=r.id
  AND t.tenant_id=r.tenant_id
 )=21

 AND NOT EXISTS (
  SELECT 1
  FROM orchestration_graph_violations v
  WHERE v.run_id=r.id
  AND v.tenant_id=r.tenant_id
 )

 AND NOT EXISTS (
  SELECT 1
  FROM orchestration_tasks t
  WHERE t.run_id=r.id
  AND t.tenant_id=r.tenant_id
  AND t.state<>'accepted'
 )

 AND (
  SELECT COUNT(DISTINCT d.specialist)
  FROM orchestration_authorized_dependencies d
  WHERE d.run_id=r.id
  AND d.tenant_id=r.tenant_id
 )=21;

CREATE TRIGGER orchestration_secure_completion
BEFORE UPDATE OF state ON orchestration_runs

WHEN NEW.state='completed'
 AND OLD.state<>'completed'

BEGIN

 SELECT CASE
 WHEN NOT EXISTS (
  SELECT 1
  FROM orchestration_completion_candidates c
  WHERE c.run_id=NEW.id
  AND c.tenant_id=NEW.tenant_id
 )
 THEN RAISE(
  ABORT,'workflow-completion-not-authorized'
 )
 END;

 SELECT CASE
 WHEN (
  SELECT COUNT(DISTINCT d.specialist)
  FROM orchestration_authorized_dependencies d
  WHERE d.run_id=NEW.id
  AND d.tenant_id=NEW.tenant_id
  AND d.approved_at<=unixepoch()
  AND d.approved_at>=unixepoch()-604800
  AND d.expires_at>unixepoch()
 )<>21
 THEN RAISE(
  ABORT,'workflow-completion-approval-invalid'
 )
 END;

END;

CREATE TRIGGER orchestration_no_direct_completion
BEFORE INSERT ON orchestration_runs

WHEN NEW.state='completed'

BEGIN
 SELECT RAISE(
  ABORT,'direct-completion-forbidden'
 );
END;
