CREATE TABLE IF NOT EXISTS commercial_private_offers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL REFERENCES delivery_workflows(id) ON DELETE CASCADE,
  quote_reference TEXT NOT NULL,
  title TEXT NOT NULL,
  quote_summary TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','closed')),
  default_subject TEXT NOT NULL,
  default_message TEXT NOT NULL,
  documents_json TEXT NOT NULL CHECK (json_valid(documents_json)),
  updated_at INTEGER NOT NULL,
  UNIQUE (tenant_id,workflow_id,quote_reference)
);
CREATE INDEX IF NOT EXISTS commercial_private_offers_active
  ON commercial_private_offers(tenant_id,status,expires_at);
