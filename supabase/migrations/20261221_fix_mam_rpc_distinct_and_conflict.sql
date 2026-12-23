-- Community OS — Fix Atomic MAM Ledger RPC Conflict Target & Distinct Member Counting
-- Additive, non-destructive migration (NO table drops, NO row deletions, preserves all existing data).
--
-- ROOT CAUSE FIXED:
--   Migration 20261214_scoped_subscriptions_mam.sql replaced UNIQUE (workspace_id, month_key, identity_key)
--   with expression unique index:
--     idx_mam_ledger_scoped_unique ON monthly_active_members_ledger (workspace_id, month_key, identity_key, COALESCE(scope_key, ''))
--   The prior record_workspace_monthly_active_member() RPC (from 20261203) still executed:
--     ON CONFLICT (workspace_id, month_key, identity_key) DO UPDATE ...
--   causing PostgreSQL runtime error 42P10 on every new member insert once 20261214 is applied.
--   It also used COUNT(*) instead of COUNT(DISTINCT COALESCE('user:' || user_id, identity_key)),
--   which could double-count linked members appearing in more than one scope_key.
--
-- DO NOT apply automatically to production without owner review & backup.
--
-- =============================================================================
-- ROLLBACK SQL (run manually only if reverting to the 20261203 9-arg signature):
--   DROP FUNCTION IF EXISTS record_workspace_monthly_active_member(
--     TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
--   );
--   -- Then re-run CREATE OR REPLACE FUNCTION from 20261203_billing_workspaces_mam_whop.sql
--   -- (note: only works with ON CONFLICT if the 3-column unique constraint is restored).
-- =============================================================================

-- Drop the prior 9-argument overload first so calls omitting p_scope_key cannot trigger 42725 ambiguity.
DROP FUNCTION IF EXISTS record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER
);

-- Ensure prerequisite scope_key column exists (safe even if 20261214 was not run yet).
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

-- Ensure the expected expression unique index exists (idempotent guard).
CREATE UNIQUE INDEX IF NOT EXISTS idx_mam_ledger_scoped_unique
  ON monthly_active_members_ledger (workspace_id, month_key, identity_key, COALESCE(scope_key, ''));

CREATE OR REPLACE FUNCTION record_workspace_monthly_active_member(
  p_workspace_id TEXT,
  p_owner_user_id TEXT,
  p_month_key TEXT,
  p_identity_key TEXT,
  p_user_id TEXT DEFAULT NULL,
  p_platform TEXT DEFAULT 'web',
  p_external_user_id TEXT DEFAULT NULL,
  p_community_id TEXT DEFAULT NULL,
  p_max_mam INTEGER DEFAULT 100,
  p_scope_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id TEXT;
  v_ext_key TEXT;
  v_current_count INTEGER;
  v_now TIMESTAMPTZ := NOW();
  v_scope_key TEXT := NULLIF(BTRIM(COALESCE(p_scope_key, '')), '');
BEGIN
  -- Serialize concurrent writes for the same workspace + UTC calendar month
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id || ':' || p_month_key));

  -- Ensure billing workspace row exists atomically
  INSERT INTO billing_workspaces (id, owner_user_id, created_at, updated_at)
  VALUES (p_workspace_id, p_owner_user_id, v_now, v_now)
  ON CONFLICT (id) DO NOTHING;

  -- Owner is always exempt from MAM quota
  IF p_user_id IS NOT NULL AND p_user_id = p_owner_user_id THEN
    SELECT COUNT(DISTINCT COALESCE('user:' || user_id, identity_key)) INTO v_current_count
    FROM monthly_active_members_ledger
    WHERE workspace_id = p_workspace_id AND month_key = p_month_key;

    RETURN jsonb_build_object(
      'allowed', true,
      'newly_counted', false,
      'already_counted', true,
      'current_count', v_current_count,
      'reason', 'owner_exempt'
    );
  END IF;

  -- Check canonical user:<userId> or exact identity_key first (workspace-wide deduplication)
  SELECT id INTO v_existing_id
  FROM monthly_active_members_ledger
  WHERE workspace_id = p_workspace_id
    AND month_key = p_month_key
    AND (
      identity_key = p_identity_key
      OR (p_user_id IS NOT NULL AND user_id = p_user_id)
      OR (p_user_id IS NOT NULL AND identity_key = ('user:' || p_user_id))
    )
  LIMIT 1;

  -- If member recently linked Telegram/Discord to a web account, upgrade external row to user:<userId>
  IF v_existing_id IS NULL AND p_user_id IS NOT NULL AND p_external_user_id IS NOT NULL AND p_platform IN ('telegram', 'discord') THEN
    v_ext_key := (CASE WHEN p_platform = 'telegram' THEN 'tg:' ELSE 'discord:' END) || p_external_user_id;
    UPDATE monthly_active_members_ledger
    SET identity_key = 'user:' || p_user_id,
        user_id = p_user_id,
        scope_key = COALESCE(scope_key, v_scope_key),
        last_seen_at = v_now
    WHERE id = (
      SELECT id
      FROM monthly_active_members_ledger
      WHERE workspace_id = p_workspace_id
        AND month_key = p_month_key
        AND identity_key = v_ext_key
      LIMIT 1
    )
    RETURNING id INTO v_existing_id;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE monthly_active_members_ledger
    SET last_seen_at = v_now,
        user_id = COALESCE(user_id, p_user_id),
        external_user_id = COALESCE(external_user_id, p_external_user_id),
        scope_key = COALESCE(scope_key, v_scope_key)
    WHERE id = v_existing_id;

    SELECT COUNT(DISTINCT COALESCE('user:' || user_id, identity_key)) INTO v_current_count
    FROM monthly_active_members_ledger
    WHERE workspace_id = p_workspace_id AND month_key = p_month_key;

    RETURN jsonb_build_object(
      'allowed', true,
      'newly_counted', false,
      'already_counted', true,
      'current_count', v_current_count
    );
  END IF;

  -- Count distinct MAMs in this workspace & month before inserting a new row
  SELECT COUNT(DISTINCT COALESCE('user:' || user_id, identity_key)) INTO v_current_count
  FROM monthly_active_members_ledger
  WHERE workspace_id = p_workspace_id AND month_key = p_month_key;

  IF v_current_count >= p_max_mam THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'newly_counted', false,
      'already_counted', false,
      'current_count', v_current_count,
      'reason', 'monthly_active_members_cap_reached'
    );
  END IF;

  -- Conflict target matches idx_mam_ledger_scoped_unique exactly (fixes PostgreSQL 42P10)
  INSERT INTO monthly_active_members_ledger (
    id, workspace_id, owner_user_id, month_key, identity_key,
    user_id, platform, external_user_id, community_id, scope_key, first_seen_at, last_seen_at
  )
  VALUES (
    'mam_' || replace(gen_random_uuid()::text, '-', ''),
    p_workspace_id,
    p_owner_user_id,
    p_month_key,
    p_identity_key,
    p_user_id,
    COALESCE(p_platform, 'web'),
    p_external_user_id,
    p_community_id,
    v_scope_key,
    v_now,
    v_now
  )
  ON CONFLICT (workspace_id, month_key, identity_key, COALESCE(scope_key, '')) DO UPDATE
    SET last_seen_at = EXCLUDED.last_seen_at,
        user_id = COALESCE(monthly_active_members_ledger.user_id, EXCLUDED.user_id),
        external_user_id = COALESCE(monthly_active_members_ledger.external_user_id, EXCLUDED.external_user_id);

  SELECT COUNT(DISTINCT COALESCE('user:' || user_id, identity_key)) INTO v_current_count
  FROM monthly_active_members_ledger
  WHERE workspace_id = p_workspace_id AND month_key = p_month_key;

  RETURN jsonb_build_object(
    'allowed', true,
    'newly_counted', true,
    'already_counted', false,
    'current_count', v_current_count
  );
END;
$$;

-- Restrict RPC execution strictly to server-side service_role
REVOKE EXECUTE ON FUNCTION record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
) TO service_role;
