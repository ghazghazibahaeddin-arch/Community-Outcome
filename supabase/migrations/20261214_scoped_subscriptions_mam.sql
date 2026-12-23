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
DO $$
DECLARE
  u_name TEXT;
BEGIN
  SELECT con.conname INTO u_name
  FROM pg_constraint con
  WHERE con.conrelid = 'monthly_active_members_ledger'::regclass
    AND con.contype = 'u'
    AND (
      SELECT array_agg(att.attname::TEXT ORDER BY att.attname)
      FROM unnest(con.conkey) AS k(attnum)
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
    ) = ARRAY['identity_key', 'month_key', 'workspace_id'];
  IF u_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE monthly_active_members_ledger DROP CONSTRAINT %I', u_name);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mam_ledger_scoped_unique
  ON monthly_active_members_ledger (workspace_id, month_key, identity_key, COALESCE(scope_key, ''));
