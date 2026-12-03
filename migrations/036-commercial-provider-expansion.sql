CREATE TABLE provider_connections_expanded (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','paypal','payfast','paystack','yoco','binance','vast','runpod','groq','salad','salad-ai','lightning')),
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
INSERT INTO provider_connections_expanded SELECT * FROM provider_connections;
DROP TABLE provider_connections;
ALTER TABLE provider_connections_expanded RENAME TO provider_connections;

CREATE TABLE provider_oauth_states_expanded (
  state_hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','paypal','yoco')),
  owner_sub TEXT NOT NULL,
  owner_generation INTEGER NOT NULL,
  verifier_ciphertext TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
INSERT INTO provider_oauth_states_expanded SELECT * FROM provider_oauth_states;
DROP TABLE provider_oauth_states;
ALTER TABLE provider_oauth_states_expanded RENAME TO provider_oauth_states;
CREATE INDEX provider_oauth_expiry ON provider_oauth_states(expires_at);
