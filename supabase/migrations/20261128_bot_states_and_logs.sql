-- Community OS — Additive Bot Conversation State & Interaction Logs Migration
-- Preserves existing schema & adds persistent wizard states, interaction logs, and clean state deletion.

CREATE TABLE IF NOT EXISTS bot_conversation_states (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  external_user_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  community_id TEXT,
  flow TEXT NOT NULL,
  step TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_interaction_logs (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  community_id TEXT,
  external_user_id TEXT,
  user_id TEXT,
  chat_id TEXT,
  interaction_type TEXT NOT NULL,
  action_name TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  latency_ms INT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Strict RLS (Service Role bypasses RLS; block direct anon/authenticated reads)
ALTER TABLE bot_conversation_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_interaction_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON bot_conversation_states FROM anon, authenticated;
REVOKE ALL ON bot_interaction_logs FROM anon, authenticated;

-- Indexes for fast lookups & TTL cleanup
CREATE INDEX IF NOT EXISTS idx_bot_states_lookup ON bot_conversation_states(platform, external_user_id, chat_id);
CREATE INDEX IF NOT EXISTS idx_bot_states_expires ON bot_conversation_states(expires_at);
CREATE INDEX IF NOT EXISTS idx_bot_logs_comm ON bot_interaction_logs(community_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_logs_platform ON bot_interaction_logs(platform, created_at DESC);
