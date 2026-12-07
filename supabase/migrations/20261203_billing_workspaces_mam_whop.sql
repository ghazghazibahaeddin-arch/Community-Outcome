-- Community OS — Workspace Billing, Atomic Monthly Active Members (MAM) Ledger & Whop Checkouts
-- Additive, non-destructive migration preserving existing users, communities, and memberships.

-- 1. Extend pending_checkouts with workspace & Whop Checkout Configuration tracking
ALTER TABLE pending_checkouts
  ADD COLUMN IF NOT EXISTS billing_workspace_id TEXT,
  ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS whop_checkout_config_id TEXT;

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_ws ON pending_checkouts(billing_workspace_id);
CREATE INDEX IF NOT EXISTS idx_pending_checkouts_whop_cfg ON pending_checkouts(whop_checkout_config_id);

-- 2. Owner-scoped Billing Workspaces table (1 billing workspace per community owner)
CREATE TABLE IF NOT EXISTS billing_workspaces (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'pro')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'past_due', 'canceled', 'expired')),
  provider TEXT NOT NULL DEFAULT 'manual' CHECK (provider IN ('whop', 'gumroad', 'manual')),
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  provider_plan_id TEXT,
  amount_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_interval TEXT NOT NULL DEFAULT 'month',
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '365 days'),
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at TIMESTAMPTZ,
  last_payment_event_id TEXT,
  last_payment_at TIMESTAMPTZ,
  community_mode TEXT NOT NULL DEFAULT 'unified' CHECK (community_mode IN ('unified', 'separate')),
  active_telegram_group_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  active_discord_server_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_workspaces_owner ON billing_workspaces(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_billing_workspaces_sub ON billing_workspaces(provider_subscription_id);

-- 3. Persistent Monthly Active Members (MAM) Ledger
-- Deduplicates users across Telegram & Discord when linked under 1 user account (identity_key = 'user:<userId>'),
-- never decrements when a member leaves/unlinks, and scopes cleanly per workspace + UTC calendar month (YYYY-MM).
CREATE TABLE IF NOT EXISTS monthly_active_members_ledger (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES billing_workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'telegram', 'discord')),
  external_user_id TEXT,
  community_id TEXT REFERENCES communities(id) ON DELETE SET NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, month_key, identity_key)
);

CREATE INDEX IF NOT EXISTS idx_mam_ledger_ws_month ON monthly_active_members_ledger(workspace_id, month_key);
CREATE INDEX IF NOT EXISTS idx_mam_ledger_user_month ON monthly_active_members_ledger(user_id, month_key);

-- 4. Track 80% / 100% monthly quota notifications so owner is warned cleanly once per threshold per month
CREATE TABLE IF NOT EXISTS monthly_active_warnings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES billing_workspaces(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  threshold_pct INTEGER NOT NULL DEFAULT 80,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, month_key, threshold_pct)
);

-- 5. Enable Row-Level Security (RLS) matching Community OS service-role authoritative pattern
ALTER TABLE billing_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_active_members_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_active_warnings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'billing_workspaces' AND policyname = 'service_role_all_billing_workspaces'
  ) THEN
    CREATE POLICY service_role_all_billing_workspaces ON billing_workspaces
      FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'monthly_active_members_ledger' AND policyname = 'service_role_all_mam_ledger'
  ) THEN
    CREATE POLICY service_role_all_mam_ledger ON monthly_active_members_ledger
      FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'monthly_active_warnings' AND policyname = 'service_role_all_mam_warnings'
  ) THEN
    CREATE POLICY service_role_all_mam_warnings ON monthly_active_warnings
      FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 6. Atomic MAM Ledger RPC Function (race-safe advisory lock per workspace + month)
CREATE OR REPLACE FUNCTION record_workspace_monthly_active_member(
  p_workspace_id TEXT,
  p_owner_user_id TEXT,
  p_month_key TEXT,
  p_identity_key TEXT,
  p_user_id TEXT DEFAULT NULL,
  p_platform TEXT DEFAULT 'web',
  p_external_user_id TEXT DEFAULT NULL,
  p_community_id TEXT DEFAULT NULL,
  p_max_mam INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing_id TEXT;
  v_ext_key TEXT;
  v_current_count INTEGER;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  -- Acquire transaction-level advisory lock keyed on workspace + month
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id || ':' || p_month_key));

  -- Ensure billing workspace row exists atomically
  INSERT INTO billing_workspaces (id, owner_user_id, created_at, updated_at)
  VALUES (p_workspace_id, p_owner_user_id, v_now, v_now)
  ON CONFLICT (id) DO NOTHING;

  -- Owner is always exempt from MAM quota
  IF p_user_id IS NOT NULL AND p_user_id = p_owner_user_id THEN
    SELECT COUNT(*) INTO v_current_count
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

  -- Check canonical user:<userId> or exact identity_key first
  SELECT id INTO v_existing_id
  FROM monthly_active_members_ledger
  WHERE workspace_id = p_workspace_id
    AND month_key = p_month_key
    AND (
      identity_key = p_identity_key
      OR (p_user_id IS NOT NULL AND user_id = p_user_id)
    )
  LIMIT 1;

  -- If user recently linked an external identity, merge external key (tg:<id> / discord:<id>) into user:<userId>
  IF v_existing_id IS NULL AND p_user_id IS NOT NULL AND p_external_user_id IS NOT NULL AND p_platform IN ('telegram', 'discord') THEN
    v_ext_key := (CASE WHEN p_platform = 'telegram' THEN 'tg:' ELSE 'discord:' END) || p_external_user_id;
    UPDATE monthly_active_members_ledger
    SET identity_key = 'user:' || p_user_id,
        user_id = p_user_id,
        last_seen_at = v_now
    WHERE workspace_id = p_workspace_id
      AND month_key = p_month_key
      AND identity_key = v_ext_key
    RETURNING id INTO v_existing_id;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE monthly_active_members_ledger
    SET last_seen_at = v_now,
        user_id = COALESCE(user_id, p_user_id),
        external_user_id = COALESCE(external_user_id, p_external_user_id)
    WHERE id = v_existing_id;

    SELECT COUNT(*) INTO v_current_count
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
  SELECT COUNT(*) INTO v_current_count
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

  INSERT INTO monthly_active_members_ledger (
    id, workspace_id, owner_user_id, month_key, identity_key,
    user_id, platform, external_user_id, community_id, first_seen_at, last_seen_at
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
    v_now,
    v_now
  )
  ON CONFLICT (workspace_id, month_key, identity_key) DO UPDATE
    SET last_seen_at = EXCLUDED.last_seen_at;

  SELECT COUNT(*) INTO v_current_count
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
