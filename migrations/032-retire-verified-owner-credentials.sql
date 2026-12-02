-- Commercial verification is recorded only after an Access-verified owner session
-- successfully reads the commercial dashboard data.
CREATE TRIGGER IF NOT EXISTS owner_retire_after_commercial_verification
AFTER UPDATE OF commercial_verified_at ON owner_auth
WHEN NEW.commercial_verified_at IS NOT NULL AND NEW.legacy_retired = 0
BEGIN
  UPDATE owner_auth SET legacy_retired=1
  WHERE id=NEW.id AND NEW.pin_hash IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM owner_sessions
      WHERE generation=NEW.generation AND pin_verified_at IS NOT NULL AND expires_at>unixepoch()
    );
END;
