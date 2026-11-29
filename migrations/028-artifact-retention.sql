CREATE TABLE website_artifact_retention_events (
 artifact_id TEXT NOT NULL,
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 run_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 specification_id TEXT,
 generator_version TEXT NOT NULL,
 sha256 TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('archived','deleted')),
 actor TEXT NOT NULL CHECK(length(actor)=64),
 occurred_at INTEGER NOT NULL,
 purge_after INTEGER NOT NULL,
 PRIMARY KEY(artifact_id,action)
);

CREATE INDEX website_artifact_retention_by_run
ON website_artifact_retention_events(tenant_id,run_id,version);

CREATE TRIGGER website_artifact_retention_insert_guard
BEFORE INSERT ON website_artifact_retention_events
WHEN NEW.occurred_at<>unixepoch() OR NOT EXISTS (
 SELECT 1 FROM website_artifacts a WHERE a.id=NEW.artifact_id AND a.tenant_id=NEW.tenant_id
 AND a.run_id=NEW.run_id AND a.version=NEW.version AND a.generator_version=NEW.generator_version
 AND a.specification_id IS NEW.specification_id AND a.sha256=NEW.sha256
 AND ((NEW.action='archived' AND a.state<>'archived' AND NEW.purge_after>=NEW.occurred_at+86400)
 OR (NEW.action='deleted' AND a.state='archived' AND EXISTS (
  SELECT 1 FROM website_artifact_retention_events e WHERE e.artifact_id=a.id AND e.action='archived'
   AND e.purge_after=NEW.purge_after AND e.purge_after<=unixepoch()))))
 OR EXISTS (SELECT 1 FROM website_artifact_retention_events WHERE artifact_id=NEW.artifact_id AND action=NEW.action)
BEGIN SELECT RAISE(ABORT,'artifact retention denied'); END;

CREATE TRIGGER website_artifact_retention_update_guard
BEFORE UPDATE ON website_artifact_retention_events
BEGIN SELECT RAISE(ABORT,'immutable artifact retention event'); END;

CREATE TRIGGER website_artifact_retention_delete_guard
BEFORE DELETE ON website_artifact_retention_events
BEGIN SELECT RAISE(ABORT,'immutable artifact retention event'); END;

DROP TRIGGER website_artifact_state_guard;
CREATE TRIGGER website_artifact_state_guard
BEFORE UPDATE OF state ON website_artifacts
WHEN NOT (
 OLD.state=NEW.state
 OR (OLD.state='private-draft' AND NEW.state='review')
 OR (OLD.state='review' AND NEW.state IN ('approved','rejected'))
 OR (NEW.state='archived' AND EXISTS (
  SELECT 1 FROM website_artifact_retention_events e WHERE e.artifact_id=OLD.id AND e.action='archived'))
)
BEGIN SELECT RAISE(ABORT,'invalid artifact transition'); END;

DROP TRIGGER website_artifact_delete_guard;
CREATE TRIGGER website_artifact_delete_guard
BEFORE DELETE ON website_artifacts
WHEN OLD.state<>'archived' OR NOT EXISTS (
 SELECT 1 FROM website_artifact_retention_events e WHERE e.artifact_id=OLD.id AND e.action='deleted'
 AND e.occurred_at=unixepoch() AND e.purge_after<=unixepoch())
BEGIN SELECT RAISE(ABORT,'artifact deletion denied'); END;

CREATE TRIGGER website_artifact_tombstone_guard
BEFORE INSERT ON website_artifacts
WHEN EXISTS (SELECT 1 FROM website_artifact_retention_events e
 WHERE e.action='deleted' AND (e.artifact_id=NEW.id OR (e.tenant_id=NEW.tenant_id AND e.run_id=NEW.run_id
 AND (e.version=NEW.version OR (e.specification_id IS NOT NULL AND e.specification_id=NEW.specification_id
 AND e.generator_version=NEW.generator_version)))))
BEGIN SELECT RAISE(ABORT,'deleted artifact identity'); END;
