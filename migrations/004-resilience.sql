CREATE TABLE IF NOT EXISTS discovery_snapshots (
  category TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('provider', 'regional')),
  fetched_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (category, kind)
);
CREATE TABLE IF NOT EXISTS discovery_health (
  provider TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL DEFAULT 0,
  last_status INTEGER,
  checked_at INTEGER
);
CREATE TABLE IF NOT EXISTS marketing_consent (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose = 'marketing-email'),
  notice TEXT NOT NULL,
  proof TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, subject, purpose)
);
CREATE TABLE IF NOT EXISTS marketing_suppression (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose = 'marketing-email'),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, subject, purpose)
);
CREATE TABLE IF NOT EXISTS marketing_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('consent','withdraw','delete','approve')),
  reference TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS marketing_events_by_time ON marketing_events(tenant_id, created_at);

ALTER TABLE prospects ADD COLUMN kind TEXT;
ALTER TABLE prospects ADD COLUMN observed_at TEXT;
ALTER TABLE prospects ADD COLUMN confidence TEXT;
