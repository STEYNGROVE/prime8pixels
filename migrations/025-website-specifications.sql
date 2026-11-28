CREATE TABLE website_specifications (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 run_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),
 specification_json TEXT NOT NULL
 CHECK(json_valid(specification_json)),
 sha256 TEXT NOT NULL CHECK(
  length(sha256)=64
  AND sha256 NOT GLOB '*[^0-9a-f]*'
 ),
 state TEXT NOT NULL DEFAULT 'review'
 CHECK(state IN ('review','approved','rejected','revoked')),
 created_at INTEGER NOT NULL,
 reviewed_at INTEGER,
 reviewed_by TEXT,
 UNIQUE(tenant_id,run_id,version),
 FOREIGN KEY(tenant_id,run_id)
 REFERENCES orchestration_runs(tenant_id,id),
 CHECK(
  length(CAST(specification_json AS BLOB))<=65536
 ),
 CHECK(
  state='review'
  OR (
   reviewed_at IS NOT NULL
   AND reviewed_by IS NOT NULL
  )
 )
);

CREATE INDEX website_specification_lookup
ON website_specifications(
 tenant_id,run_id,version DESC
);

CREATE TRIGGER website_specification_immutable
BEFORE UPDATE OF
 id,tenant_id,run_id,version,
 specification_json,sha256,created_at
ON website_specifications
BEGIN
 SELECT RAISE(ABORT,'immutable specification');
END;

CREATE TRIGGER website_specification_initial_state
BEFORE INSERT ON website_specifications
WHEN NEW.state<>'review'
BEGIN
 SELECT RAISE(ABORT,'review required');
END;

CREATE TRIGGER website_specification_transition
BEFORE UPDATE OF state ON website_specifications
WHEN NOT (
 OLD.state=NEW.state
 OR (
  OLD.state='review'
  AND NEW.state IN ('approved','rejected')
 )
 OR (
  OLD.state='approved'
  AND NEW.state='revoked'
 )
)
BEGIN
 SELECT RAISE(ABORT,'invalid specification transition');
END;

CREATE TRIGGER website_specification_authorization
BEFORE INSERT ON website_specifications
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

CREATE TRIGGER website_specification_replace_guard
BEFORE INSERT ON website_specifications
WHEN EXISTS (
 SELECT 1 FROM website_specifications
 WHERE id=NEW.id
 OR (
  tenant_id=NEW.tenant_id
  AND run_id=NEW.run_id
  AND version=NEW.version
 )
)
BEGIN
 SELECT RAISE(ABORT,'specification already exists');
END;
