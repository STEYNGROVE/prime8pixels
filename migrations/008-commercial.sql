CREATE TABLE IF NOT EXISTS commercial_source_snapshots (
  town TEXT NOT NULL,
  category TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (town, category)
);
CREATE TABLE IF NOT EXISTS commercial_candidates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  town TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  provider TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  website_listed INTEGER NOT NULL CHECK (website_listed IN (0,1)),
  template TEXT NOT NULL,
  workflow_id TEXT REFERENCES delivery_workflows(id) ON DELETE SET NULL,
  audit_state TEXT CHECK (audit_state IN ('measured','unavailable')),
  audit TEXT,
  draft TEXT,
  draft_state TEXT CHECK (draft_state IN ('review','accepted')),
  created_at INTEGER NOT NULL,
  UNIQUE(tenant_id,source)
);
CREATE INDEX IF NOT EXISTS commercial_tenant_created ON commercial_candidates(tenant_id,created_at);
CREATE TABLE IF NOT EXISTS commercial_events (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES commercial_candidates(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('import','verify','audit','draft','accept-draft')),
  occurred_at INTEGER NOT NULL
);
