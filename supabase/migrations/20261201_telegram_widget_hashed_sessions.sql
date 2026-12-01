-- Community OS — Persistent Hashed Sessions & Telegram Login Widget Schema Hardening
-- Safe additive migration preserving existing users, communities, and memberships.

-- 1. Harden auth_sessions: store SHA-256 token_hash instead of raw session secrets,
--    add sliding idle timeout + absolute lifetime + revocation + provider metadata.
ALTER TABLE auth_sessions
  ADD COLUMN IF NOT EXISTS token_hash TEXT,
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS external_user_id TEXT,
  ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS absolute_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

ALTER TABLE auth_sessions
  ALTER COLUMN token DROP NOT NULL;

UPDATE auth_sessions
SET
  token_hash = COALESCE(token_hash, encode(digest(token, 'sha256'), 'hex')),
  last_active_at = COALESCE(last_active_at, created_at, NOW()),
  absolute_expires_at = COALESCE(absolute_expires_at, created_at + INTERVAL '90 days')
WHERE token_hash IS NULL OR absolute_expires_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_sessions_token_hash
  ON auth_sessions(token_hash)
  WHERE token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);

-- 2. Extend memberships with platform + external IDs for strict auditability across Telegram & Discord
ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS platform TEXT,
  ADD COLUMN IF NOT EXISTS external_user_id TEXT,
  ADD COLUMN IF NOT EXISTS external_chat_id TEXT;

CREATE INDEX IF NOT EXISTS idx_memberships_platform_ext_user
  ON memberships(platform, external_user_id)
  WHERE external_user_id IS NOT NULL;

-- 3. Optional owner-configurable group-verification admission policy on invite codes
ALTER TABLE invite_codes
  ADD COLUMN IF NOT EXISTS require_group_verification BOOLEAN NOT NULL DEFAULT FALSE;
