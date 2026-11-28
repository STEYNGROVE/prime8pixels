CREATE TABLE IF NOT EXISTS delivery_workflows (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('discovered','verified','qualified','designed','quoted','approved','onboarded','delivery-ready')),
  version INTEGER NOT NULL CHECK(version >= 1),
  score INTEGER CHECK(score BETWEEN 0 AND 100),
  quote TEXT,
  visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)),
  updated_at INTEGER NOT NULL,
  next_review_at INTEGER,
  attention_at INTEGER
);
CREATE INDEX IF NOT EXISTS delivery_by_tenant ON delivery_workflows(tenant_id,updated_at);
CREATE INDEX IF NOT EXISTS delivery_review_due ON delivery_workflows(next_review_at) WHERE attention_at IS NULL;
CREATE TABLE IF NOT EXISTS delivery_events (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES delivery_workflows(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  task TEXT NOT NULL,
  actor TEXT NOT NULL CHECK(actor IN ('operator','customer','system')),
  evidence TEXT NOT NULL,
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS delivery_events_by_workflow ON delivery_events(workflow_id,version);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_active_source ON delivery_workflows(tenant_id,source,title COLLATE NOCASE)
  WHERE stage != 'delivery-ready';
