CREATE TABLE IF NOT EXISTS owner_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation INTEGER NOT NULL DEFAULT 0,
  pin_salt TEXT,
  pin_hash TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  enrollment_expires INTEGER NOT NULL DEFAULT 0,
  commercial_verified_at INTEGER,
  recovery_hash TEXT,
  recovery_expires INTEGER,
  legacy_retired INTEGER NOT NULL DEFAULT 0 CHECK (legacy_retired IN (0, 1))
);
INSERT OR IGNORE INTO owner_auth (id) VALUES (1);

CREATE TABLE IF NOT EXISTS owner_sessions (
  token_hash TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  generation INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  pin_verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS owner_sessions_expiry ON owner_sessions(expires_at);

CREATE TABLE IF NOT EXISTS owner_passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  generation INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_challenges (
  challenge TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  subject TEXT NOT NULL,
  generation INTEGER NOT NULL,
  session_hash TEXT,
  expires_at INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS owner_retire_legacy
AFTER UPDATE OF legacy_retired ON owner_auth
WHEN NEW.legacy_retired = 1 AND OLD.legacy_retired = 0
BEGIN
  DELETE FROM credentials WHERE role = 'operator';
END;
