-- Community OS — Additive Production Authoritative Migration
-- Hardens Row-Level Security (RLS), adds all missing domain & Pro tables,
-- and introduces atomic PostgreSQL RPC functions to eliminate race conditions.

-- 1. DROP OVERLY PERMISSIVE POLICIES FROM INITIAL MIGRATION
DROP POLICY IF EXISTS "Public communities read" ON communities;
DROP POLICY IF EXISTS "Public requests read" ON requests;
DROP POLICY IF EXISTS "Public tasks read" ON tasks;
DROP POLICY IF EXISTS "Public contributions read" ON contributions;
DROP POLICY IF EXISTS "Public subscriptions read" ON subscriptions;
DROP POLICY IF EXISTS "Public referrals read" ON referrals;

-- 2. ENABLE RLS ON EVERY SENSITIVE CORE TABLE
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE communities ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_connection_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;

-- 3. ADD MISSING COLUMNS TO EXISTING TABLES FOR COMPLETE AUTHORITATIVE SYNC
ALTER TABLE communities ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'General';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS rules JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS welcome_message TEXT DEFAULT '';
ALTER TABLE communities ADD COLUMN IF NOT EXISTS branding JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE memberships ADD COLUMN IF NOT EXISTS first_meaningful_action_at TIMESTAMPTZ;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'started';
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS warnings_count INT NOT NULL DEFAULT 0;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS moderation_note TEXT;

ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS ip TEXT;

-- 4. ADDITIONAL DOMAIN & PRO FEATURE TABLES
CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL,
  question TEXT NOT NULL,
  question_ar TEXT,
  alternatives JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open',
  winning_alternative_id TEXT,
  execution_plan_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS execution_plans (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  source_poll_id TEXT,
  title TEXT NOT NULL,
  agreed_outcome TEXT,
  lead_owner_id TEXT,
  deadline TIMESTAMPTZ,
  tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expert_profiles (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  declared_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  verified_specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
  experience_bio TEXT,
  available_hours_per_week INT NOT NULL DEFAULT 2,
  assistance_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_slots JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_consultations INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  expert_profile_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  requested_slot TEXT NOT NULL,
  topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS task_handoffs (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  previous_owner_id TEXT NOT NULL,
  next_owner_id TEXT NOT NULL,
  context_notes TEXT,
  transferred_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  accepted BOOLEAN NOT NULL DEFAULT FALSE,
  transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS intents (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  intent_type TEXT NOT NULL,
  target_title TEXT,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'declared',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mutual_attestations (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  related_objective TEXT NOT NULL,
  party_one_id TEXT NOT NULL,
  party_one_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  party_one_statement TEXT,
  party_two_id TEXT NOT NULL,
  party_two_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  party_two_statement TEXT,
  evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  contribution_id TEXT NOT NULL,
  filed_by_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_reviewer_id TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_notes TEXT,
  audit_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outcomes (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  objective TEXT NOT NULL,
  participating_member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  delivered_result TEXT NOT NULL,
  confirmation_status TEXT NOT NULL DEFAULT 'pending',
  evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  shareable BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS portfolio_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  outcome_record_id TEXT NOT NULL,
  title TEXT NOT NULL,
  role_description TEXT,
  community_name TEXT,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_public BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_ar TEXT,
  content TEXT NOT NULL,
  category TEXT,
  author_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_reviewed_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  review_due_interval_days INT NOT NULL DEFAULT 30,
  version INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'current',
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  superseded_by_id TEXT
);

CREATE TABLE IF NOT EXISTS source_cards (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  factual_claim TEXT NOT NULL,
  primary_source TEXT NOT NULL,
  source_context TEXT,
  reviewer_id TEXT NOT NULL,
  reviewed_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  uncertainty_notes TEXT,
  is_current BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS action_links (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  link_type TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  target_entity_id TEXT,
  audience TEXT NOT NULL DEFAULT 'public',
  required_role TEXT,
  expires_at TIMESTAMPTZ,
  max_uses INT,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  referral_code TEXT,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_events (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  date TIMESTAMPTZ NOT NULL,
  location TEXT,
  rsvps JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmed_attendees JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS agent_kits (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_ar TEXT,
  trigger_event TEXT NOT NULL,
  conditions TEXT,
  allowed_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  requires_human_approval BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'active',
  execution_count INT NOT NULL DEFAULT 0,
  last_executed_at TIMESTAMPTZ,
  action_log JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link_url TEXT,
  type TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  channel_attempts JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'update',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  channels JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invite_codes (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  created_by TEXT NOT NULL,
  role_assigned TEXT NOT NULL DEFAULT 'member',
  max_uses INT NOT NULL DEFAULT 1,
  uses_count INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  target_user_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. MONETIZATION & PRO TABLES (Pending Checkouts, Scheduled Publishing, API Keys, Outbound Webhooks, Webhook Dedupe, Rate Limits)
CREATE TABLE IF NOT EXISTS pending_checkouts (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'whop',
  checkout_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS scheduled_posts (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channels JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  published_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_api_keys (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT UNIQUE NOT NULL,
  scopes JSONB NOT NULL DEFAULT '["read"]'::jsonb,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS outbound_webhooks (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_triggered_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES outbound_webhooks(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  status_code INT,
  success BOOLEAN NOT NULL DEFAULT FALSE,
  error TEXT,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bot_webhook_dedupe (
  interaction_id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hits INT NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. ENABLE STRICT RLS ON ALL NEW TABLES (Deny anon/authenticated direct access; Service Role bypasses RLS)
ALTER TABLE polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE execution_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE expert_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE mutual_attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE invite_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pending_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbound_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_webhook_dedupe ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_state_kv ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- 7. INDEXES & CONSTRAINTS
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_community_unique ON subscriptions(community_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_posts_due ON scheduled_posts(status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON community_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_pending_checkouts_comm ON pending_checkouts(community_id, status);

-- 8. ATOMIC POSTGRES RPC FUNCTIONS (CONCURRENCY-SAFE)
CREATE OR REPLACE FUNCTION claim_task_atomic(p_task_id TEXT, p_user_id TEXT)
RETURNS TABLE(claimed BOOLEAN, reason TEXT, assignee_id TEXT, status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row tasks%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'not_found'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;
  IF v_row.assignee_id IS NOT NULL AND v_row.assignee_id <> '' AND v_row.assignee_id <> p_user_id THEN
    RETURN QUERY SELECT FALSE, 'already_claimed'::TEXT, v_row.assignee_id, v_row.status;
    RETURN;
  END IF;
  UPDATE tasks
  SET assignee_id = p_user_id,
      status = CASE WHEN tasks.status = 'todo' OR tasks.status = 'pending' THEN 'in_progress' ELSE tasks.status END
  WHERE id = p_task_id;
  RETURN QUERY SELECT TRUE, 'ok'::TEXT, p_user_id, 'in_progress'::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION redeem_invite_atomic(p_code TEXT)
RETURNS TABLE(redeemed BOOLEAN, reason TEXT, community_id TEXT, role_assigned TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_inv invite_codes%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM invite_codes WHERE UPPER(code) = UPPER(p_code) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'invalid_code'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;
  IF v_inv.is_revoked THEN
    RETURN QUERY SELECT FALSE, 'revoked'::TEXT, v_inv.community_id, v_inv.role_assigned;
    RETURN;
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at < NOW() THEN
    RETURN QUERY SELECT FALSE, 'expired'::TEXT, v_inv.community_id, v_inv.role_assigned;
    RETURN;
  END IF;
  IF v_inv.uses_count >= v_inv.max_uses THEN
    RETURN QUERY SELECT FALSE, 'exhausted'::TEXT, v_inv.community_id, v_inv.role_assigned;
    RETURN;
  END IF;
  UPDATE invite_codes SET uses_count = uses_count + 1 WHERE id = v_inv.id;
  RETURN QUERY SELECT TRUE, 'ok'::TEXT, v_inv.community_id, v_inv.role_assigned;
END;
$$;

CREATE OR REPLACE FUNCTION accept_offer_atomic(p_offer_id TEXT)
RETURNS TABLE(accepted BOOLEAN, reason TEXT, request_id TEXT, specialist_id TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer offers%ROWTYPE;
BEGIN
  SELECT * INTO v_offer FROM offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'not_found'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;
  IF v_offer.status = 'accepted' THEN
    RETURN QUERY SELECT TRUE, 'already_accepted'::TEXT, v_offer.request_id, v_offer.specialist_id;
    RETURN;
  END IF;
  UPDATE offers SET status = 'accepted' WHERE id = v_offer.id;
  UPDATE offers SET status = 'declined' WHERE request_id = v_offer.request_id AND id <> v_offer.id AND status = 'pending';
  UPDATE requests SET status = 'matched' WHERE id = v_offer.request_id;
  RETURN QUERY SELECT TRUE, 'ok'::TEXT, v_offer.request_id, v_offer.specialist_id;
END;
$$;

CREATE OR REPLACE FUNCTION check_rate_limit_atomic(p_bucket_key TEXT, p_limit INT, p_window_ms INT)
RETURNS TABLE(allowed BOOLEAN, remaining INT, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_reset TIMESTAMPTZ := v_now + (p_window_ms || ' milliseconds')::INTERVAL;
  v_hits INT;
  v_cur_reset TIMESTAMPTZ;
BEGIN
  INSERT INTO rate_limits (bucket_key, hits, reset_at)
  VALUES (p_bucket_key, 1, v_reset)
  ON CONFLICT (bucket_key) DO UPDATE
  SET hits = CASE WHEN rate_limits.reset_at <= v_now THEN 1 ELSE rate_limits.hits + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= v_now THEN v_reset ELSE rate_limits.reset_at END
  RETURNING rate_limits.hits, rate_limits.reset_at INTO v_hits, v_cur_reset;

  RETURN QUERY SELECT (v_hits <= p_limit), GREATEST(0, p_limit - v_hits), v_cur_reset;
END;
$$;
