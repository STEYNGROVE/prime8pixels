CREATE TABLE IF NOT EXISTS specialist_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  workflow_id TEXT REFERENCES delivery_workflows(id) ON DELETE SET NULL,
  specialist TEXT NOT NULL,
  module TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('queued','running','review','accepted','failed','cancelled')),
  language TEXT NOT NULL CHECK(language IN ('en','af')),
  notes TEXT NOT NULL,
  source TEXT,
  result TEXT,
  failure TEXT,
  lease TEXT,
  lease_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS specialist_tenant_created ON specialist_jobs(tenant_id,created_at);
CREATE INDEX IF NOT EXISTS specialist_claim ON specialist_jobs(state,created_at);
CREATE TABLE IF NOT EXISTS specialist_events (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES specialist_jobs(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  actor TEXT NOT NULL CHECK(actor IN ('operator','worker')),
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS specialist_event_job ON specialist_events(job_id,occurred_at);
