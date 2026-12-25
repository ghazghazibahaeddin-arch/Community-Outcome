-- =============================================================================
-- Community OS — Consolidated Migration (Clean, Idempotent, Non-Destructive)
-- File: 20261224_consolidated_growth_and_workspace_billing.sql
--
-- Consolidates and replaces the following superseded / fragmented migrations:
--   - 20261214_scoped_subscriptions_mam.sql        (caused 42P10 without 20261221)
--   - 20261218_pending_checkouts_scope.sql         (merged into Section 1)
--   - 20261221_fix_mam_rpc_distinct_and_conflict.sql (merged into Section 1)
--   - 20261222_workspace_scoped_billing_states.sql (merged; fixed constraint loop & comment)
--   - 20261223_member_growth_engine_personal_tables.sql (merged into Section 2)
--   - 20261224_personal_value_organic_growth_engine.sql (merged; added REVOKE anon/authenticated)
--   - 20261224b_workspace_binding_uniqueness.sql   (merged; fixed connected_at column & REVOKE)
--
-- Safety Guarantees:
--   * Zero DROP TABLE, DELETE, or TRUNCATE statements.
--   * Fully idempotent (safe to re-run multiple times in Supabase SQL Editor).
--   * Strict RLS + service_role access only (anon/authenticated explicitly revoked).
--   * Matches exact column names in 20261101, 20261120, 20261129, and 20261203.
--
-- Prerequisites:
--   20261101_init_schema.sql, 20261120_production_authoritative_rls.sql,
--   20261128_bot_states_and_logs.sql, 20261129_member_identity_discovery_routing.sql,
--   20261201_telegram_widget_hashed_sessions.sql, 20261203_billing_workspaces_mam_whop.sql,
--   20261208_fix_service_role_table_grants.sql, 20261216_community_experience.sql
--
-- =============================================================================
-- ROLLBACK SQL (manual reference — run only if reverting specific additions):
--   -- 1. Revert 10-arg MAM RPC function:
--   -- DROP FUNCTION IF EXISTS record_workspace_monthly_active_member(
--   --   TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
--   -- );
--   -- 2. Revert scoped webhook columns & index:
--   -- DROP INDEX IF EXISTS idx_payment_webhook_events_scope_received;
--   -- ALTER TABLE public.payment_webhook_events
--   --   DROP COLUMN IF EXISTS payment_status,
--   --   DROP COLUMN IF EXISTS currency,
--   --   DROP COLUMN IF EXISTS amount_usd,
--   --   DROP COLUMN IF EXISTS scope_key;
--   -- 3. Revert lifecycle CHECK constraints:
--   -- ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_lifecycle_check;
--   -- ALTER TABLE public.billing_workspaces DROP CONSTRAINT IF EXISTS billing_workspaces_status_lifecycle_check;
--   -- 4. Revert optional new tables (ONLY after taking a backup):
--   -- DROP TABLE IF EXISTS public.workspace_migration_review, public.growth_events,
--   --   public.owner_integration_proposals, public.focus_sprints, public.idea_entries,
--   --   public.feedback_requests, public.relay_challenges, public.skill_exchange_matches,
--   --   public.skill_exchange_listings, public.skill_proofs, public.open_rooms,
--   --   public.open_projects, public.saved_items, public.personal_goals;
-- =============================================================================

-- =============================================================================
-- SECTION 1: WORKSPACE-SCOPED BILLING, 9 LIFECYCLE STATES & ATOMIC MAM LEDGER
-- =============================================================================

-- 1.1) Pending Checkouts scope columns
ALTER TABLE public.pending_checkouts
  ADD COLUMN IF NOT EXISTS billing_workspace_id TEXT,
  ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS whop_checkout_config_id TEXT,
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS scope_platform TEXT,
  ADD COLUMN IF NOT EXISTS scope_external_id TEXT;

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_ws
  ON public.pending_checkouts (billing_workspace_id);
CREATE INDEX IF NOT EXISTS idx_pending_checkouts_whop_cfg
  ON public.pending_checkouts (whop_checkout_config_id);
CREATE INDEX IF NOT EXISTS idx_pending_checkouts_scope
  ON public.pending_checkouts (scope_key);

-- 1.2) Scoped Subscriptions columns & unique index (1 independent subscription per workspace scope)
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS scope_platform TEXT DEFAULT 'community',
  ADD COLUMN IF NOT EXISTS scope_external_id TEXT,
  ADD COLUMN IF NOT EXISTS scope_label TEXT;

DROP INDEX IF EXISTS public.idx_subscriptions_community_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_scope_unique
  ON public.subscriptions (COALESCE(scope_key, 'community:' || community_id));

-- Drop ALL prior status CHECK constraints on subscriptions before adding canonical 9-state check
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.subscriptions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS %I', rec.conname);
  END LOOP;
END
$$;

ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_status_lifecycle_check
  CHECK (status IN (
    'draft',
    'pending_payment',
    'payment_verification',
    'active',
    'pending',
    'past_due',
    'canceled',
    'expired',
    'suspended'
  ));

-- 1.3) Billing Workspaces optional columns & canonical 9-state lifecycle check
DO $$
DECLARE
  rec RECORD;
BEGIN
  IF to_regclass('public.billing_workspaces') IS NOT NULL THEN
    ALTER TABLE public.billing_workspaces
      ADD COLUMN IF NOT EXISTS last_payment_event_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_payment_status TEXT;

    FOR rec IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.billing_workspaces'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.billing_workspaces DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;

    ALTER TABLE public.billing_workspaces
      ADD CONSTRAINT billing_workspaces_status_lifecycle_check
      CHECK (status IN (
        'draft',
        'pending_payment',
        'payment_verification',
        'active',
        'pending',
        'past_due',
        'canceled',
        'expired',
        'suspended'
      ));
  END IF;
END
$$;

-- 1.4) Payment Webhook Events strict per-workspace scoping (prevents cross-workspace history leaks)
ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS amount_usd NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS currency TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT;

UPDATE public.payment_webhook_events
SET scope_key = COALESCE(
  scope_key,
  payload->>'scope_key',
  payload->'data'->'metadata'->>'scope_key',
  payload->'metadata'->>'scope_key',
  CASE WHEN community_id IS NOT NULL THEN 'community:' || community_id ELSE NULL END
)
WHERE scope_key IS NULL;

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_scope_received
  ON public.payment_webhook_events (scope_key, received_at DESC);

-- 1.5) Scoped Monthly Active Members (MAM) Ledger unique index
ALTER TABLE public.monthly_active_members_ledger
  ADD COLUMN IF NOT EXISTS scope_key TEXT;

DROP INDEX IF EXISTS public.monthly_active_members_ledger_workspace_id_month_key_identity_key_key;

DO $$
DECLARE
  u_name TEXT;
BEGIN
  SELECT con.conname INTO u_name
  FROM pg_constraint con
  WHERE con.conrelid = 'public.monthly_active_members_ledger'::regclass
    AND con.contype = 'u'
    AND (
      SELECT array_agg(att.attname::TEXT ORDER BY att.attname)
      FROM unnest(con.conkey) AS k(attnum)
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
    ) = ARRAY['identity_key', 'month_key', 'workspace_id'];

  IF u_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.monthly_active_members_ledger DROP CONSTRAINT IF EXISTS %I', u_name);
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mam_ledger_scoped_unique
  ON public.monthly_active_members_ledger (workspace_id, month_key, identity_key, COALESCE(scope_key, ''));

-- 1.6) Atomic 10-arg MAM Ledger RPC (drops legacy 9-arg overload to prevent 42725 ambiguity)
DROP FUNCTION IF EXISTS record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER
);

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

  -- Upgrade external row (tg:<id> / discord:<id>) to canonical user:<userId> when linked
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

REVOKE EXECUTE ON FUNCTION record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION record_workspace_monthly_active_member(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT
) TO service_role;

-- =============================================================================
-- SECTION 2: MEMBER GROWTH ENGINE (PERSONAL GOALS, SAVED ITEMS & EXTENSIONS)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.personal_goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  target_date TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  evidence_url TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_personal_goals_user_id ON public.personal_goals (user_id);

CREATE TABLE IF NOT EXISTS public.saved_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  community_id TEXT,
  title TEXT NOT NULL,
  url TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_items_user_id ON public.saved_items (user_id);

ALTER TABLE public.portfolio_items
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'personal_entry',
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'project',
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS evidence_url TEXT,
  ADD COLUMN IF NOT EXISTS entry_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB,
  ADD COLUMN IF NOT EXISTS personal_preferences JSONB;

-- =============================================================================
-- SECTION 3: PERSONAL VALUE & ORGANIC GROWTH ENGINE (11 NORMALIZED TABLES)
-- =============================================================================

-- 3.1) Open Projects (Fork/Remix lineage & scope separation)
CREATE TABLE IF NOT EXISTS public.open_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  goal TEXT NOT NULL DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'seeking_help', 'completed', 'archived')),
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  links JSONB NOT NULL DEFAULT '[]'::jsonb,
  progress_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  collaborator_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  help_request_note TEXT,
  parent_project_id TEXT,
  root_project_id TEXT,
  original_author_id TEXT,
  fork_count INTEGER NOT NULL DEFAULT 0 CHECK (fork_count >= 0),
  source_idea_id TEXT,
  source_room_id TEXT,
  promoted_to_portfolio_id TEXT,
  promoted_to_challenge_id TEXT,
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_open_projects_owner ON public.open_projects (owner_id);
CREATE INDEX IF NOT EXISTS idx_open_projects_scope ON public.open_projects (scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_open_projects_community ON public.open_projects (community_id) WHERE community_id IS NOT NULL;

-- 3.2) Open Rooms (5 types: help_decide, review_work, improve_idea, quick_vote, brainstorm)
CREATE TABLE IF NOT EXISTS public.open_rooms (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'public' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('help_decide', 'review_work', 'improve_idea', 'quick_vote', 'brainstorm')),
  title TEXT NOT NULL,
  question TEXT NOT NULL,
  description TEXT,
  material_url TEXT,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  votes JSONB NOT NULL DEFAULT '[]'::jsonb,
  responses JSONB NOT NULL DEFAULT '[]'::jsonb,
  allow_guest_vote BOOLEAN NOT NULL DEFAULT TRUE,
  allow_guest_comment BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'archived')),
  expires_at TIMESTAMPTZ,
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  share_clicks INTEGER NOT NULL DEFAULT 0 CHECK (share_clicks >= 0),
  referred_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  promoted_to_project_id TEXT,
  promoted_to_idea_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_open_rooms_owner ON public.open_rooms (owner_id);
CREATE INDEX IF NOT EXISTS idx_open_rooms_scope_status ON public.open_rooms (scope, status, created_at DESC);

-- 3.3) Skill Proof Lab (4-stage honest progression)
CREATE TABLE IF NOT EXISTS public.skill_proofs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  prompt_id TEXT,
  source_relay_challenge_id TEXT,
  domain TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  title TEXT NOT NULL,
  evidence_url TEXT,
  explanation TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'self_declared' CHECK (status IN ('self_declared', 'evidence_submitted', 'peer_reviewed', 'verified')),
  reviews JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  promoted_to_portfolio_id TEXT,
  verified_by_user_id TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skill_proofs_user ON public.skill_proofs (user_id);
CREATE INDEX IF NOT EXISTS idx_skill_proofs_public_status ON public.skill_proofs (is_public, status, created_at DESC);

-- 3.4) Skill Exchange Listings (non-monetary Offer / Need)
CREATE TABLE IF NOT EXISTS public.skill_exchange_listings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'public' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('offer', 'need')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  interests JSONB NOT NULL DEFAULT '[]'::jsonb,
  help_type TEXT NOT NULL DEFAULT 'skill',
  availability TEXT NOT NULL DEFAULT '',
  location_mode TEXT NOT NULL DEFAULT 'remote' CHECK (location_mode IN ('remote', 'local', 'hybrid')),
  location TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'in_progress', 'completed', 'closed')),
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skill_exchange_listings_user ON public.skill_exchange_listings (user_id);
CREATE INDEX IF NOT EXISTS idx_skill_exchange_listings_scope_kind ON public.skill_exchange_listings (scope, kind, status);

-- 3.5) Skill Exchange Matches (mutual consent + outcomes)
CREATE TABLE IF NOT EXISTS public.skill_exchange_matches (
  id TEXT PRIMARY KEY,
  offer_listing_id TEXT NOT NULL,
  need_listing_id TEXT,
  initiator_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'completed')),
  mutual_consent_at TIMESTAMPTZ,
  outcome_summary TEXT,
  outcome_url TEXT,
  completed_at TIMESTAMPTZ,
  initiator_portfolio_item_id TEXT,
  recipient_portfolio_item_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skill_exchange_matches_users ON public.skill_exchange_matches (initiator_id, recipient_id, status);

-- 3.6) Challenge Relay (public user challenges + Fork/Remix & Pass)
CREATE TABLE IF NOT EXISTS public.relay_challenges (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'public' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'creative',
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  skill_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_days INTEGER,
  submission_guide TEXT NOT NULL DEFAULT '',
  participant_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  submissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  parent_challenge_id TEXT,
  root_challenge_id TEXT,
  original_author_id TEXT,
  source_project_id TEXT,
  fork_count INTEGER NOT NULL DEFAULT 0 CHECK (fork_count >= 0),
  invite_pass_count INTEGER NOT NULL DEFAULT 0 CHECK (invite_pass_count >= 0),
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_relay_challenges_creator ON public.relay_challenges (creator_id);
CREATE INDEX IF NOT EXISTS idx_relay_challenges_scope_status ON public.relay_challenges (scope, status, created_at DESC);

-- 3.7) Feedback Requests (structured work reviews & clarifications)
CREATE TABLE IF NOT EXISTS public.feedback_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'public' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  title TEXT NOT NULL,
  work_url TEXT,
  context_summary TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL,
  response_guidelines TEXT,
  linked_project_id TEXT,
  linked_room_id TEXT,
  linked_proof_id TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  responses JSONB NOT NULL DEFAULT '[]'::jsonb,
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_requests_owner ON public.feedback_requests (owner_id);
CREATE INDEX IF NOT EXISTS idx_feedback_requests_scope_status ON public.feedback_requests (scope, status, created_at DESC);

-- 3.8) Idea Garden (Contribution Lineage + Fork/Remix + Convert to Project)
CREATE TABLE IF NOT EXISTS public.idea_entries (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'public' CHECK (scope IN ('personal', 'public', 'community')),
  community_id TEXT,
  kind TEXT NOT NULL DEFAULT 'idea' CHECK (kind IN ('idea', 'question', 'solution')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  interests JSONB NOT NULL DEFAULT '[]'::jsonb,
  seeking_collaborators BOOLEAN NOT NULL DEFAULT FALSE,
  lineage JSONB NOT NULL DEFAULT '[]'::jsonb,
  parent_idea_id TEXT,
  root_idea_id TEXT,
  original_author_id TEXT,
  fork_count INTEGER NOT NULL DEFAULT 0 CHECK (fork_count >= 0),
  converted_to_project_id TEXT,
  source_room_id TEXT,
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idea_entries_author ON public.idea_entries (author_id);
CREATE INDEX IF NOT EXISTS idx_idea_entries_scope ON public.idea_entries (scope, created_at DESC);

-- 3.9) Focus Sprints (10/25/45m solo/public, zero camera/device surveillance)
CREATE TABLE IF NOT EXISTS public.focus_sprints (
  id TEXT PRIMARY KEY,
  host_user_id TEXT NOT NULL,
  host_name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'public')),
  title TEXT NOT NULL,
  task_note TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes IN (10, 25, 45)),
  participant_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL,
  outcomes_by_user JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_focus_sprints_host ON public.focus_sprints (host_user_id);
CREATE INDEX IF NOT EXISTS idx_focus_sprints_scope_status ON public.focus_sprints (scope, status, started_at DESC);

-- 3.10) Member-to-Owner Integration Proposals (non-spam; owner verification required)
CREATE TABLE IF NOT EXISTS public.owner_integration_proposals (
  id TEXT PRIMARY KEY,
  proposer_user_id TEXT NOT NULL,
  proposer_name TEXT NOT NULL,
  group_name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram', 'discord')),
  note TEXT,
  proposal_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'shared' CHECK (status IN ('shared', 'viewed', 'accepted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_proposals_proposer ON public.owner_integration_proposals (proposer_user_id);

-- 3.11) Organic Growth Funnel Events (real events only, zero vanity counts)
CREATE TABLE IF NOT EXISTS public.growth_events (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  event TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  referrer_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_growth_events_event_created ON public.growth_events (event, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_growth_events_user ON public.growth_events (user_id) WHERE user_id IS NOT NULL;

-- =============================================================================
-- SECTION 3B: PERSONAL LIMITS, CREDITS WALLET, BOOST, REFERRALS & STORAGE
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.personal_limits_configs (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  active_open_projects INTEGER NOT NULL DEFAULT 3 CHECK (active_open_projects >= 0),
  new_open_rooms_per_month INTEGER NOT NULL DEFAULT 2 CHECK (new_open_rooms_per_month >= 0),
  active_open_rooms INTEGER NOT NULL DEFAULT 2 CHECK (active_open_rooms >= 0),
  max_responses_per_room INTEGER NOT NULL DEFAULT 30 CHECK (max_responses_per_room >= 1),
  challenges_created_per_month INTEGER NOT NULL DEFAULT 2 CHECK (challenges_created_per_month >= 0),
  challenge_participations_per_month INTEGER NOT NULL DEFAULT 10 CHECK (challenge_participations_per_month >= 0),
  active_exchange_offers INTEGER NOT NULL DEFAULT 1 CHECK (active_exchange_offers >= 0),
  active_exchange_needs INTEGER NOT NULL DEFAULT 1 CHECK (active_exchange_needs >= 0),
  new_exchange_proposals_per_month INTEGER NOT NULL DEFAULT 5 CHECK (new_exchange_proposals_per_month >= 0),
  skill_proof_submissions_per_month INTEGER NOT NULL DEFAULT 2 CHECK (skill_proof_submissions_per_month >= 0),
  weekly_story_per_week INTEGER NOT NULL DEFAULT 1 CHECK (weekly_story_per_week >= 0),
  personal_storage_bytes BIGINT NOT NULL DEFAULT 104857600 CHECK (personal_storage_bytes >= 0),
  max_file_size_bytes BIGINT NOT NULL DEFAULT 10485760 CHECK (max_file_size_bytes >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS public.credit_pricing_configs (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  tiers JSONB NOT NULL DEFAULT '{"light":1,"medium":5,"heavy":10}'::jsonb,
  operations JSONB NOT NULL DEFAULT '{"project_deep_analytics":"light","skill_proof_readiness_audit":"medium","weekly_story_full_export":"heavy"}'::jsonb,
  boost_daily_spend_limit INTEGER NOT NULL DEFAULT 20 CHECK (boost_daily_spend_limit >= 1),
  referral_reward_credits INTEGER NOT NULL DEFAULT 100 CHECK (referral_reward_credits >= 0),
  referral_reward_boost_days INTEGER NOT NULL DEFAULT 7 CHECK (referral_reward_boost_days >= 1),
  referral_cooldown_days INTEGER NOT NULL DEFAULT 60 CHECK (referral_cooldown_days >= 1),
  qualified_referrals_required INTEGER NOT NULL DEFAULT 5 CHECK (qualified_referrals_required >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS public.personal_usage_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  period_key TEXT NOT NULL,
  entity_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  bytes BIGINT CHECK (bytes IS NULL OR bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_personal_usage_user_metric_period ON public.personal_usage_ledger (user_id, metric, period_key);

CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('grant', 'reserve', 'commit', 'refund', 'expire')),
  status TEXT NOT NULL CHECK (status IN ('granted', 'reserved', 'committed', 'refunded', 'expired')),
  source TEXT NOT NULL,
  related_action TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_created ON public.credit_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_transactions_expiry ON public.credit_transactions (expires_at) WHERE expires_at IS NOT NULL AND status = 'granted';

CREATE TABLE IF NOT EXISTS public.personal_boosts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('referral_reward', 'admin')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  credits_granted INTEGER NOT NULL DEFAULT 0 CHECK (credits_granted >= 0),
  daily_credit_limit INTEGER NOT NULL DEFAULT 20 CHECK (daily_credit_limit >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired')),
  reward_cycle_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_personal_boosts_user_status ON public.personal_boosts (user_id, status, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.qualified_referrals (
  id TEXT PRIMARY KEY,
  referrer_user_id TEXT NOT NULL,
  referred_user_id TEXT NOT NULL UNIQUE, -- Immutable 1:1 attribution
  room_id TEXT,
  email_normalized TEXT,
  identity_verified BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  meaningful_action_completed BOOLEAN NOT NULL DEFAULT FALSE,
  meaningful_action_type TEXT,
  device_signal_hash TEXT,
  duplicate_flag BOOLEAN NOT NULL DEFAULT FALSE,
  self_referral_flag BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'qualified', 'disqualified')),
  disqualification_reason TEXT,
  reward_cycle_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  qualified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qualified_referrals_referrer_status ON public.qualified_referrals (referrer_user_id, status);

CREATE TABLE IF NOT EXISTS public.personal_storage_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_personal_storage_files_user ON public.personal_storage_files (user_id, created_at DESC);

-- =============================================================================
-- SECTION 4: WORKSPACE BINDING UNIQUENESS & DUPLICATE QUARANTINE TABLE
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.workspace_migration_review (
  id TEXT PRIMARY KEY,
  source_table TEXT NOT NULL,
  record_id TEXT NOT NULL,
  platform TEXT,
  external_id TEXT,
  reason TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'resolved', 'ignored')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_table, record_id)
);

DO $$
BEGIN
  IF to_regclass('public.community_connections') IS NOT NULL THEN
    -- Quarantine any legacy duplicate active bindings WITHOUT deleting rows.
    -- Uses connected_at, id (exact columns from 20261129_member_identity_discovery_routing.sql).
    INSERT INTO public.workspace_migration_review (
      id, source_table, record_id, platform, external_id, reason, payload
    )
    SELECT
      'wmr_' || cc.id,
      'community_connections',
      cc.id,
      cc.platform,
      cc.external_chat_id,
      'duplicate_active_external_binding',
      to_jsonb(cc)
    FROM (
      SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY platform, external_chat_id ORDER BY connected_at ASC, id ASC) AS rn
      FROM public.community_connections
      WHERE connection_status IS DISTINCT FROM 'disconnected'
        AND external_chat_id IS NOT NULL
        AND external_chat_id <> ''
    ) cc
    WHERE cc.rn > 1
    ON CONFLICT (source_table, record_id) DO NOTHING;

    -- Create partial unique index only when zero active duplicates remain
    IF NOT EXISTS (
      SELECT 1
      FROM public.community_connections
      WHERE connection_status IS DISTINCT FROM 'disconnected'
        AND external_chat_id IS NOT NULL
        AND external_chat_id <> ''
      GROUP BY platform, external_chat_id
      HAVING COUNT(*) > 1
    ) THEN
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_community_connection_platform_chat
        ON public.community_connections (platform, external_chat_id)
        WHERE connection_status IS DISTINCT FROM 'disconnected'
          AND external_chat_id IS NOT NULL
          AND external_chat_id <> '';
    END IF;
  END IF;
END
$$;

-- =============================================================================
-- SECTION 5: STRICT ROW-LEVEL SECURITY (service_role ONLY, anon/authenticated REVOKED)
-- =============================================================================

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'personal_goals',
    'saved_items',
    'open_projects',
    'open_rooms',
    'skill_proofs',
    'skill_exchange_listings',
    'skill_exchange_matches',
    'relay_challenges',
    'feedback_requests',
    'idea_entries',
    'focus_sprints',
    'owner_integration_proposals',
    'growth_events',
    'personal_limits_configs',
    'credit_pricing_configs',
    'personal_usage_ledger',
    'credit_transactions',
    'personal_boosts',
    'qualified_referrals',
    'personal_storage_files',
    'workspace_migration_review'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS service_role_all_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY service_role_all_%I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      tbl,
      tbl
    );
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
  END LOOP;
END
$$;
