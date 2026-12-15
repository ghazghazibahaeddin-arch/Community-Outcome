-- Community OS — Scoped Subscriptions & Scoped MAM Ledger Support
-- Additive migration preserving existing records while allowing per-community, per-server, and per-group billing scopes.

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS scope_platform TEXT DEFAULT 'community',
  ADD COLUMN IF NOT EXISTS scope_external_id TEXT,
  ADD COLUMN IF NOT EXISTS scope_label TEXT;

DROP INDEX IF EXISTS idx_subscriptions_community_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_scope_unique
  ON subscriptions (COALESCE(scope_key, 'community:' || community_id));

ALTER TABLE monthly_active_members_ledger
  ADD COLUMN IF NOT EXISTS scope_key TEXT;

DROP INDEX IF EXISTS monthly_active_members_ledger_workspace_id_month_key_identity_key_key;
ALTER TABLE monthly_active_members_ledger
  DROP CONSTRAINT IF EXISTS monthly_active_members_ledger_workspace_id_month_key_identity_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mam_ledger_scoped_unique
  ON monthly_active_members_ledger (workspace_id, month_key, identity_key, COALESCE(scope_key, ''));
