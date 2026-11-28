CREATE TABLE IF NOT EXISTS quota (
  scope TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  hits INTEGER NOT NULL CHECK (hits > 0),
  PRIMARY KEY (scope, bucket)
);
CREATE INDEX IF NOT EXISTS quota_by_bucket ON quota(bucket);

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS credentials (
  token_sha256 TEXT PRIMARY KEY NOT NULL CHECK (length(token_sha256) = 64),
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('customer', 'operator')),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  next_step TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_by_tenant ON projects(tenant_id);
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  consent_notice TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new', 'contacted')),
  UNIQUE (tenant_id, email)
);
