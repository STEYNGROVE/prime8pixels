CREATE TABLE orchestration_recovery_budget (
 bucket INTEGER PRIMARY KEY,
 used INTEGER NOT NULL DEFAULT 0
 CHECK(used BETWEEN 0 AND 6)
);

CREATE TRIGGER orchestration_recovery_daily_budget
BEFORE UPDATE OF retry_count
ON orchestration_execution_recovery

WHEN NEW.retry_count=OLD.retry_count+1

BEGIN

 INSERT INTO orchestration_recovery_budget (
  bucket,used
 )
 VALUES (
  (unixepoch()/86400)*86400,1
 )
 ON CONFLICT(bucket)
 DO UPDATE SET used=used+1;

END;
