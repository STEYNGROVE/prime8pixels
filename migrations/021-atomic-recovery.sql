CREATE TRIGGER orchestration_recovery_requeue
AFTER UPDATE OF retry_count
ON orchestration_execution_recovery

WHEN NEW.retry_count=OLD.retry_count+1

BEGIN

 SELECT CASE WHEN NOT EXISTS (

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
   AND j.module=t.module

  JOIN orchestration_evidence e
   ON e.tenant_id=t.tenant_id
   AND e.run_id=t.run_id
   AND e.specialist=t.specialist

  WHERE t.id=NEW.task_id
   AND t.tenant_id=NEW.tenant_id
   AND r.id=NEW.run_id
   AND j.id=NEW.job_id

   AND r.state IN (
    'pending','running','review','failed'
   )

   AND t.state IN (
    'queued','running','failed'
   )

   AND t.specialist IN (
    'business_discovery',
    'lead_verification',
    'opportunity_scoring'
   )

   AND t.mode NOT IN ('groq','audit')

   AND j.state='failed'
   AND j.failure='lease-expired'
   AND j.result IS NULL
   AND j.lease IS NULL
   AND j.lease_until IS NULL

   AND j.updated_at+
    CASE OLD.retry_count
     WHEN 0 THEN 60
     ELSE 120
    END <= unixepoch()

   AND OLD.next_retry_at<=unixepoch()

   AND e.state='approved'
   AND e.approved_by IS NOT NULL
   AND e.approved_at<=unixepoch()
   AND e.approved_at>=unixepoch()-604800
   AND e.expires_at>unixepoch()
   AND e.notes=j.notes
   AND e.source IS j.source

   AND NOT EXISTS (
    SELECT 1
    FROM orchestration_dependency_ancestry a

    WHERE a.tenant_id=t.tenant_id
     AND a.run_id=t.run_id
     AND a.task_id=t.id

     AND NOT EXISTS (
      SELECT 1
      FROM orchestration_authorized_dependencies p

      WHERE p.tenant_id=t.tenant_id
       AND p.run_id=t.run_id
       AND p.specialist=a.ancestor
       AND p.approved_at<=unixepoch()
       AND p.approved_at>=unixepoch()-604800
       AND p.expires_at>unixepoch()
     )
   )

   AND NOT EXISTS (
    SELECT 1
    FROM orchestration_tasks other

    WHERE other.tenant_id=t.tenant_id
     AND other.run_id=t.run_id
     AND other.id<>t.id
     AND other.state IN ('failed','cancelled')
   )

 ) THEN RAISE(
  ABORT,'recovery-authorization-denied'
 ) END;

 UPDATE specialist_jobs

 SET state='queued',
     failure=NULL,
     updated_at=unixepoch()

 WHERE id=NEW.job_id
  AND tenant_id=NEW.tenant_id;

 UPDATE orchestration_tasks

 SET state='queued',
     failure=NULL,
     lease_token=NULL,
     lease_until=NULL,
     updated_at=unixepoch()

 WHERE id=NEW.task_id
  AND tenant_id=NEW.tenant_id;

 UPDATE orchestration_runs

 SET state='running',
     updated_at=unixepoch()

 WHERE id=NEW.run_id
  AND tenant_id=NEW.tenant_id;

 INSERT INTO specialist_events (
  id,job_id,state,actor,occurred_at
 ) VALUES (
  lower(hex(randomblob(16))),
  NEW.job_id,
  'queued',
  'worker',
  unixepoch()
 );

 INSERT INTO orchestration_events (
  id,tenant_id,run_id,task_id,
  action,actor,detail,occurred_at
 ) VALUES (
  lower(hex(randomblob(16))),
  NEW.tenant_id,
  NEW.run_id,
  NEW.task_id,
  'execution-recovered',
  'orchestrator',
  json_object(
   'jobId',NEW.job_id,
   'retryCount',NEW.retry_count
  ),
  unixepoch()
 );

END;
