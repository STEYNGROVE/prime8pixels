CREATE TRIGGER orchestration_validate_link_insert
BEFORE INSERT ON orchestration_tasks

WHEN NEW.specialist_job_id IS NOT NULL

BEGIN

 SELECT CASE WHEN NOT EXISTS (

  SELECT 1
  FROM specialist_jobs j
  JOIN orchestration_runs r
   ON r.id=NEW.run_id
   AND r.tenant_id=NEW.tenant_id

  WHERE j.id=NEW.specialist_job_id
   AND j.tenant_id=NEW.tenant_id
   AND j.workflow_id=r.workflow_id
   AND j.specialist=NEW.specialist
   AND j.module=NEW.module

 ) THEN RAISE(
  ABORT,'invalid-specialist-job-link'
 ) END;

END;


CREATE TRIGGER orchestration_validate_link_update
BEFORE UPDATE OF specialist_job_id ON orchestration_tasks

WHEN NEW.specialist_job_id IS NOT NULL

BEGIN

 SELECT CASE WHEN NOT EXISTS (

  SELECT 1
  FROM specialist_jobs j
  JOIN orchestration_runs r
   ON r.id=NEW.run_id
   AND r.tenant_id=NEW.tenant_id

  WHERE j.id=NEW.specialist_job_id
   AND j.tenant_id=NEW.tenant_id
   AND j.workflow_id=r.workflow_id
   AND j.specialist=NEW.specialist
   AND j.module=NEW.module

 ) THEN RAISE(
  ABORT,'invalid-specialist-job-link'
 ) END;

END;


CREATE TRIGGER orchestration_prevent_task_replacement
BEFORE INSERT ON orchestration_tasks

WHEN EXISTS (
 SELECT 1 FROM orchestration_tasks t
 WHERE t.specialist_job_id IS NOT NULL
 AND (
  t.id=NEW.id
  OR (
   t.run_id=NEW.run_id
   AND t.specialist=NEW.specialist
  )
  OR t.specialist_job_id=NEW.specialist_job_id
 )
)

BEGIN
 SELECT RAISE(
  ABORT,'linked-task-replacement-forbidden'
 );
END;

CREATE TRIGGER orchestration_prevent_job_replacement
BEFORE INSERT ON specialist_jobs

WHEN EXISTS (
 SELECT 1 FROM orchestration_tasks t
 WHERE t.specialist_job_id=NEW.id
)

BEGIN
 SELECT RAISE(
  ABORT,'linked-job-replacement-forbidden'
 );
END;

CREATE TRIGGER orchestration_prevent_run_replacement
BEFORE INSERT ON orchestration_runs

WHEN EXISTS (
 SELECT 1 FROM orchestration_runs r
 WHERE r.id=NEW.id
 OR (
  r.tenant_id=NEW.tenant_id
  AND r.idempotency_key=NEW.idempotency_key
 )
 OR (
  r.tenant_id=NEW.tenant_id
  AND r.candidate_id=NEW.candidate_id
  AND r.state IN (
   'pending','running','review','paused'
  )
  AND NEW.state IN (
   'pending','running','review','paused'
  )
 )
)

BEGIN
 SELECT RAISE(
  ABORT,'run-replacement-forbidden'
 );
END;
