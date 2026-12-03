CREATE TABLE IF NOT EXISTS provider_connections (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','paypal','payfast','binance','vast','runpod','groq','salad','lightning')),
  auth_kind TEXT NOT NULL CHECK (auth_kind IN ('oauth2','api-key','merchant-api')),
  credentials_ciphertext TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CONNECTED','VERIFIED','EXPIRED','UNCONFIGURED','UNAVAILABLE')),
  account_label TEXT,
  evidence_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(evidence_json)),
  scopes_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(scopes_json)),
  expires_at INTEGER,
  verified_at INTEGER,
  last_checked_at INTEGER,
  error_code TEXT,
  credential_version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id,provider)
);

CREATE TABLE IF NOT EXISTS provider_oauth_states (
  state_hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','paypal')),
  owner_sub TEXT NOT NULL,
  owner_generation INTEGER NOT NULL,
  verifier_ciphertext TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS provider_oauth_expiry ON provider_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS provider_connection_audit (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('credentials-saved','oauth-started','oauth-connected','verified','verification-failed','expired','revoked','statement-imported')),
  details TEXT NOT NULL CHECK (json_valid(details)),
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS provider_connection_audit_tenant ON provider_connection_audit(tenant_id,occurred_at DESC);
CREATE TRIGGER IF NOT EXISTS provider_connection_audit_no_update
BEFORE UPDATE ON provider_connection_audit BEGIN SELECT RAISE(ABORT,'provider connection audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS provider_connection_audit_no_delete
BEFORE DELETE ON provider_connection_audit BEGIN SELECT RAISE(ABORT,'provider connection audit is append-only'); END;

CREATE TABLE IF NOT EXISTS provider_statement_imports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  institution_label TEXT NOT NULL,
  statement_sha256 TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  transaction_count INTEGER NOT NULL,
  pending_count INTEGER NOT NULL,
  cleared_gross_cents INTEGER NOT NULL,
  fees_cents INTEGER NOT NULL,
  cleared_net_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING_OWNER_REVIEW','OWNER_ATTESTED','RECONCILED')),
  owner_sub TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  UNIQUE (tenant_id,statement_sha256)
);
CREATE TABLE IF NOT EXISTS provider_statement_transactions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  statement_id TEXT NOT NULL REFERENCES provider_statement_imports(id) ON DELETE CASCADE,
  transaction_ref_sha256 TEXT NOT NULL,
  order_reference TEXT NOT NULL,
  transaction_date TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
  gross_cents INTEGER NOT NULL,
  fee_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL,
  cleared INTEGER NOT NULL CHECK (cleared IN (0,1)),
  matched_workflow_id TEXT REFERENCES delivery_workflows(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id,transaction_ref_sha256)
);
CREATE INDEX IF NOT EXISTS provider_statement_transactions_statement ON provider_statement_transactions(tenant_id,statement_id,transaction_date);
