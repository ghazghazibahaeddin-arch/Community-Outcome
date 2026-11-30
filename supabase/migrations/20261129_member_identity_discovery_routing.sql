-- Community OS — Additive Member Identity, Community Discovery & Membership Routing Schema
-- Preserves all existing tables and user/community data cleanly.

-- 1. External OAuth / Platform Account Bindings (separate from Community OS users & email auth_accounts)
CREATE TABLE IF NOT EXISTS external_auth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('discord', 'telegram')),
  provider_user_id TEXT NOT NULL,
  provider_username TEXT,
  provider_email TEXT,
  verified_email BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_authenticated_at TIMESTAMPTZ,
  CONSTRAINT uq_external_auth_provider_uid UNIQUE (provider, provider_user_id)
);

-- 2. Normalized Community External Connections (1 Discord Guild or TG Group -> at most 1 active Community)
CREATE TABLE IF NOT EXISTS community_connections (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('discord', 'telegram')),
  external_chat_id TEXT NOT NULL,
  external_chat_name TEXT,
  connection_status TEXT NOT NULL DEFAULT 'connected_and_verified',
  bot_installed BOOLEAN NOT NULL DEFAULT FALSE,
  permissions_verified BOOLEAN NOT NULL DEFAULT FALSE,
  connected_by TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_verified_at TIMESTAMPTZ,
  CONSTRAINT uq_community_connections_platform_chat UNIQUE (platform, external_chat_id)
);

-- 3. Extend memberships with verification status, method & timestamps
ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS verification_method TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revocation_reason TEXT;

UPDATE memberships
SET
  status = CASE WHEN moderation_status = 'suspended' THEN 'suspended' ELSE COALESCE(NULLIF(status, ''), 'verified') END,
  verified_at = COALESCE(verified_at, joined_at),
  last_verified_at = COALESCE(last_verified_at, joined_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_memberships_community_user ON memberships(community_id, user_id);

-- 4. External Group / Guild Membership State Tracking
CREATE TABLE IF NOT EXISTS external_memberships (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL CHECK (platform IN ('discord', 'telegram')),
  external_chat_id TEXT NOT NULL,
  external_user_id TEXT NOT NULL,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'verified',
  verification_method TEXT,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_external_memberships_triple UNIQUE (platform, external_chat_id, external_user_id)
);

-- 5. Single-Use Group-Context Membership Entry Tickets (for Telegram /hub & safe deep entry)
CREATE TABLE IF NOT EXISTS membership_entry_tickets (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('telegram', 'discord')),
  external_user_id TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

-- Atomic ticket consumption RPC for PostgreSQL
CREATE OR REPLACE FUNCTION consume_membership_entry_ticket(
  p_token_hash TEXT,
  p_external_user_id TEXT
)
RETURNS TABLE(consumed BOOLEAN, community_id TEXT, external_chat_id TEXT, reason TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row membership_entry_tickets%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM membership_entry_tickets WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'ticket_not_found'::TEXT;
    RETURN;
  END IF;
  IF v_row.used_at IS NOT NULL OR v_row.status <> 'active' THEN
    RETURN QUERY SELECT FALSE, v_row.community_id, v_row.external_chat_id, 'ticket_already_used'::TEXT;
    RETURN;
  END IF;
  IF v_row.expires_at <= NOW() THEN
    UPDATE membership_entry_tickets SET status = 'expired' WHERE id = v_row.id;
    RETURN QUERY SELECT FALSE, v_row.community_id, v_row.external_chat_id, 'ticket_expired'::TEXT;
    RETURN;
  END IF;
  IF v_row.external_user_id <> p_external_user_id THEN
    RETURN QUERY SELECT FALSE, v_row.community_id, v_row.external_chat_id, 'external_user_mismatch'::TEXT;
    RETURN;
  END IF;

  UPDATE membership_entry_tickets
  SET status = 'used', used_at = NOW()
  WHERE id = v_row.id;

  RETURN QUERY SELECT TRUE, v_row.community_id, v_row.external_chat_id, 'ok'::TEXT;
END;
$$;

-- Strict RLS on all new tables
ALTER TABLE external_auth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_entry_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON external_auth_accounts FROM anon, authenticated;
REVOKE ALL ON community_connections FROM anon, authenticated;
REVOKE ALL ON external_memberships FROM anon, authenticated;
REVOKE ALL ON membership_entry_tickets FROM anon, authenticated;

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_ext_auth_user ON external_auth_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_comm_conn_comm ON community_connections(community_id, platform);
CREATE INDEX IF NOT EXISTS idx_ext_mem_comm_user ON external_memberships(community_id, user_id);
CREATE INDEX IF NOT EXISTS idx_entry_tickets_expires ON membership_entry_tickets(expires_at);
