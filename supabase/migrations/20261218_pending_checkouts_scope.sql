-- Additive migration: persist billing scope metadata on pending_checkouts
ALTER TABLE pending_checkouts
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS scope_platform TEXT,
  ADD COLUMN IF NOT EXISTS scope_external_id TEXT;

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_scope ON pending_checkouts(scope_key);
