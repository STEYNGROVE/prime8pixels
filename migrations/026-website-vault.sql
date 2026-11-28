CREATE VIEW website_fresh_runs AS
SELECT c.tenant_id, c.run_id
FROM orchestration_completion_candidates c
JOIN orchestration_runs r ON r.tenant_id=c.tenant_id AND r.id=c.run_id
WHERE r.state='completed' AND (
 SELECT COUNT(DISTINCT d.specialist)
 FROM orchestration_authorized_dependencies d
 WHERE d.tenant_id=c.tenant_id AND d.run_id=c.run_id
 AND d.approved_at BETWEEN unixepoch()-604800 AND unixepoch()
 AND d.expires_at>unixepoch()
)=21;

CREATE TABLE website_specification_events (
 sequence INTEGER PRIMARY KEY,
 specification_id TEXT NOT NULL REFERENCES website_specifications(id),
 state TEXT NOT NULL CHECK(state IN ('approved','rejected','revoked')),
 sha256 TEXT NOT NULL,
 operator_ref TEXT NOT NULL,
 occurred_at INTEGER NOT NULL,
 UNIQUE(specification_id,state)
);

CREATE TRIGGER website_review_guard
BEFORE UPDATE OF state,reviewed_at,reviewed_by ON website_specifications
WHEN NEW.state=OLD.state
 OR NEW.reviewed_at IS NULL OR NEW.reviewed_at<>unixepoch()
 OR NEW.reviewed_by IS NULL OR length(NEW.reviewed_by)<>64
 OR (NEW.state='approved' AND NOT EXISTS (
  SELECT 1 FROM website_fresh_runs
  WHERE tenant_id=OLD.tenant_id AND run_id=OLD.run_id
 ))
BEGIN
 SELECT RAISE(ABORT,'invalid website review');
END;

CREATE TRIGGER website_record_review
AFTER UPDATE OF state ON website_specifications
BEGIN
 INSERT INTO website_specification_events(specification_id,state,sha256,operator_ref,occurred_at)
 VALUES(NEW.id,NEW.state,NEW.sha256,NEW.reviewed_by,NEW.reviewed_at);
END;

CREATE TRIGGER website_review_event_no_update
BEFORE UPDATE ON website_specification_events
BEGIN
 SELECT RAISE(ABORT,'immutable website review');
END;

CREATE TRIGGER website_review_event_no_delete
BEFORE DELETE ON website_specification_events
BEGIN
 SELECT RAISE(ABORT,'immutable website review');
END;

CREATE TRIGGER website_review_event_insert_guard
BEFORE INSERT ON website_specification_events
WHEN EXISTS (
 SELECT 1 FROM website_specification_events WHERE sequence=NEW.sequence
 OR (specification_id=NEW.specification_id AND state=NEW.state)
) OR NOT EXISTS (
 SELECT 1 FROM website_specifications WHERE id=NEW.specification_id
 AND state=NEW.state AND sha256=NEW.sha256 AND reviewed_by=NEW.operator_ref
 AND reviewed_at=NEW.occurred_at
)
BEGIN
 SELECT RAISE(ABORT,'invalid website review event');
END;

ALTER TABLE website_artifacts ADD COLUMN specification_id TEXT REFERENCES website_specifications(id);

CREATE UNIQUE INDEX website_artifact_per_specification
ON website_artifacts(specification_id,generator_version) WHERE specification_id IS NOT NULL;

CREATE TRIGGER website_artifact_provenance_immutable
BEFORE UPDATE OF specification_id ON website_artifacts
BEGIN
 SELECT RAISE(ABORT,'immutable website artifact provenance');
END;

CREATE TRIGGER website_artifact_provenance_guard
BEFORE INSERT ON website_artifacts
WHEN NEW.specification_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM website_specifications s
 JOIN website_specification_events e ON e.specification_id=s.id AND e.state='approved'
 WHERE s.id=NEW.specification_id AND s.tenant_id=NEW.tenant_id
 AND s.run_id=NEW.run_id AND s.state='approved' AND s.sha256=e.sha256
)
BEGIN
 SELECT RAISE(ABORT,'approved website specification required');
END;

CREATE TRIGGER website_specification_capacity
BEFORE INSERT ON website_specifications
WHEN EXISTS (SELECT 1 FROM website_specifications WHERE tenant_id=NEW.tenant_id
 LIMIT 1 OFFSET 499)
BEGIN
 SELECT RAISE(ABORT,'specification capacity reached');
END;

CREATE TRIGGER website_artifact_capacity
BEFORE INSERT ON website_artifacts
WHEN NEW.specification_id IS NOT NULL AND EXISTS (
 SELECT 1 FROM website_artifacts WHERE tenant_id=NEW.tenant_id LIMIT 1 OFFSET 499
)
BEGIN
 SELECT RAISE(ABORT,'artifact capacity reached');
END;
