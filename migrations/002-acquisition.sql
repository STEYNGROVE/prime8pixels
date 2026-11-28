CREATE TABLE IF NOT EXISTS prospects (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  business_name TEXT NOT NULL,
  evidence TEXT NOT NULL,
  opportunity TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, source_url)
);
