CREATE TRIGGER orchestration_job_link_immutable
BEFORE UPDATE OF specialist_job_id
ON orchestration_tasks

WHEN OLD.specialist_job_id IS NOT NULL
 AND NEW.specialist_job_id
 IS NOT OLD.specialist_job_id

BEGIN
 SELECT RAISE(
  ABORT,'specialist-job-link-is-immutable'
 );
END;

CREATE TRIGGER orchestration_linked_task_delete
BEFORE DELETE ON orchestration_tasks

WHEN OLD.specialist_job_id IS NOT NULL

BEGIN
 SELECT RAISE(
  ABORT,'linked-task-deletion-forbidden'
 );
END;

CREATE TRIGGER orchestration_linked_job_delete
BEFORE DELETE ON specialist_jobs

WHEN EXISTS (
 SELECT 1
 FROM orchestration_tasks t
 WHERE t.specialist_job_id=OLD.id
)

BEGIN
 SELECT RAISE(
  ABORT,'linked-job-deletion-forbidden'
 );
END;

CREATE TRIGGER orchestration_linked_job_identity
BEFORE UPDATE OF
 id,tenant_id,workflow_id,specialist,module
ON specialist_jobs

WHEN EXISTS (
 SELECT 1
 FROM orchestration_tasks t
 WHERE t.specialist_job_id=OLD.id
)
AND (
 NEW.id IS NOT OLD.id
 OR NEW.tenant_id IS NOT OLD.tenant_id
 OR NEW.workflow_id IS NOT OLD.workflow_id
 OR NEW.specialist IS NOT OLD.specialist
 OR NEW.module IS NOT OLD.module
)

BEGIN
 SELECT RAISE(
  ABORT,'linked-job-identity-is-immutable'
 );
END;

CREATE TRIGGER orchestration_task_identity
BEFORE UPDATE OF id,module,mode
ON orchestration_tasks

WHEN
 NEW.id IS NOT OLD.id
 OR NEW.module IS NOT OLD.module
 OR NEW.mode IS NOT OLD.mode

BEGIN
 SELECT RAISE(
  ABORT,'task-identity-is-immutable'
 );
END;

CREATE TRIGGER orchestration_run_identity
BEFORE UPDATE OF
 id,tenant_id,candidate_id,workflow_id
ON orchestration_runs

WHEN
 NEW.id IS NOT OLD.id
 OR NEW.tenant_id IS NOT OLD.tenant_id
 OR NEW.candidate_id IS NOT OLD.candidate_id
 OR NEW.workflow_id IS NOT OLD.workflow_id

BEGIN
 SELECT RAISE(
  ABORT,'run-identity-is-immutable'
 );
END;
