CREATE TABLE IF NOT EXISTS website_artifacts (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 run_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version >= 1),
 generator_version TEXT NOT NULL,
 language TEXT NOT NULL CHECK(language IN ('en','af')),
 media_type TEXT NOT NULL CHECK(media_type = 'text/html'),
 html TEXT NOT NULL,
 sha256 TEXT NOT NULL CHECK(
   length(sha256) = 64
   AND sha256 NOT GLOB '*[^0-9a-f]*'
 ),
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 65536),
 state TEXT NOT NULL DEFAULT 'private-draft'
 CHECK(state IN (
  'private-draft','review','approved','rejected','archived'
 )),
 created_at INTEGER NOT NULL,
 UNIQUE(tenant_id,run_id,version),
 FOREIGN KEY(tenant_id,run_id)
 REFERENCES orchestration_runs(tenant_id,id),
 CHECK(length(CAST(html AS BLOB)) = bytes)
);

CREATE INDEX IF NOT EXISTS website_artifact_lookup
ON website_artifacts(tenant_id,run_id,version DESC);

CREATE TRIGGER IF NOT EXISTS website_artifact_immutable
BEFORE UPDATE OF
 id,tenant_id,run_id,version,generator_version,
 language,media_type,html,sha256,bytes,created_at
ON website_artifacts
BEGIN
 SELECT RAISE(ABORT,'immutable website artifact');
END;

CREATE TRIGGER IF NOT EXISTS website_artifact_initial_state
BEFORE INSERT ON website_artifacts
WHEN NEW.state <> 'private-draft'
BEGIN
 SELECT RAISE(ABORT,'private draft required');
END;

CREATE TRIGGER IF NOT EXISTS website_artifact_state_guard
BEFORE UPDATE OF state ON website_artifacts
WHEN NOT (
 OLD.state = NEW.state
 OR (OLD.state = 'private-draft' AND NEW.state = 'review')
 OR (OLD.state = 'review' AND NEW.state IN ('approved','rejected'))
 OR (OLD.state IN ('approved','rejected') AND NEW.state = 'archived')
)
BEGIN
 SELECT RAISE(ABORT,'invalid artifact transition');
END;

CREATE TRIGGER IF NOT EXISTS website_artifact_replace_guard
BEFORE INSERT ON website_artifacts
WHEN EXISTS (
 SELECT 1 FROM website_artifacts
 WHERE id = NEW.id
 OR (
 tenant_id = NEW.tenant_id
 AND run_id = NEW.run_id
 AND version = NEW.version
 )
)
BEGIN
 SELECT RAISE(ABORT,'artifact already exists');
END;
