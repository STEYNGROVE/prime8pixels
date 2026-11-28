CREATE TABLE orchestration_execution_recovery (
 job_id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 run_id TEXT NOT NULL,
 task_id TEXT NOT NULL UNIQUE,

 retry_count INTEGER NOT NULL DEFAULT 0
  CHECK(retry_count BETWEEN 0 AND 2),

 max_retries INTEGER NOT NULL DEFAULT 2
  CHECK(max_retries BETWEEN 0 AND 2),

 next_retry_at INTEGER NOT NULL DEFAULT 0,

 last_failure TEXT,

 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,

 CHECK(retry_count<=max_retries),

 FOREIGN KEY(job_id)
  REFERENCES specialist_jobs(id),

 FOREIGN KEY(task_id)
  REFERENCES orchestration_tasks(id),

 FOREIGN KEY(tenant_id,run_id)
  REFERENCES orchestration_runs(tenant_id,id)
);

CREATE INDEX orchestration_recovery_due
ON orchestration_execution_recovery(
 tenant_id,next_retry_at
);

CREATE TRIGGER orchestration_recovery_identity
BEFORE INSERT ON orchestration_execution_recovery
WHEN NOT EXISTS (
 SELECT 1
 FROM orchestration_tasks t

 JOIN orchestration_runs r
  ON r.id=t.run_id
  AND r.tenant_id=t.tenant_id

 JOIN specialist_jobs j
  ON j.id=t.specialist_job_id
  AND j.tenant_id=t.tenant_id
  AND j.workflow_id=r.workflow_id
  AND j.specialist=t.specialist

 WHERE t.id=NEW.task_id
  AND t.tenant_id=NEW.tenant_id
  AND t.run_id=NEW.run_id
  AND j.id=NEW.job_id
)
BEGIN
 SELECT RAISE(
  ABORT,'invalid-recovery-linkage'
 );
END;

CREATE TRIGGER orchestration_recovery_immutable
BEFORE UPDATE ON orchestration_execution_recovery
WHEN
 NEW.job_id IS NOT OLD.job_id
 OR NEW.task_id IS NOT OLD.task_id
 OR NEW.tenant_id IS NOT OLD.tenant_id
 OR NEW.run_id IS NOT OLD.run_id
 OR NEW.created_at IS NOT OLD.created_at
 OR NEW.max_retries IS NOT OLD.max_retries
 OR NEW.retry_count<OLD.retry_count
 OR NEW.retry_count>OLD.retry_count+1
BEGIN
 SELECT RAISE(
  ABORT,'invalid-recovery-mutation'
 );
END;

CREATE TRIGGER orchestration_recovery_no_delete
BEFORE DELETE ON orchestration_execution_recovery
BEGIN
 SELECT RAISE(
  ABORT,'recovery-history-deletion-forbidden'
 );
END;

CREATE TRIGGER orchestration_recovery_no_replace
BEFORE INSERT ON orchestration_execution_recovery
WHEN EXISTS (
 SELECT 1
 FROM orchestration_execution_recovery
 WHERE job_id=NEW.job_id
 OR task_id=NEW.task_id
)
BEGIN
 SELECT RAISE(
  ABORT,'recovery-replacement-forbidden'
 );
END;
