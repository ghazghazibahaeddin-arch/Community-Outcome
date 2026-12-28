-- Community OS — Forward-Only Idempotent Migration (2026-12-27)
-- Adds missing relational columns required for scope isolation, billing grace tracking,
-- and distributed scheduled-post lease/retry processing.
--
-- Tables updated (additive, non-destructive):
--   1. public.community_api_keys      -> scope_key
--   2. public.outbound_webhooks       -> scope_key
--   3. public.billing_workspaces      -> grace_period_start, grace_period_end,
--                                        last_payment_status, last_payment_event_at
--   4. public.scheduled_posts         -> scope_key, processing_started_at, claim_id,
--                                        attempts, max_attempts, next_retry_at,
--                                        delivery_status, status CHECK constraint
--
-- Rollback guide (manual, only if reverting application code first):
--   ALTER TABLE public.community_api_keys DROP COLUMN IF EXISTS scope_key;
--   ALTER TABLE public.outbound_webhooks DROP COLUMN IF EXISTS scope_key;
--   ALTER TABLE public.billing_workspaces
--     DROP COLUMN IF EXISTS grace_period_start,
--     DROP COLUMN IF EXISTS grace_period_end,
--     DROP COLUMN IF EXISTS last_payment_status,
--     DROP COLUMN IF EXISTS last_payment_event_at;
--   ALTER TABLE public.scheduled_posts DROP CONSTRAINT IF EXISTS chk_scheduled_posts_status;
--   ALTER TABLE public.scheduled_posts
--     DROP COLUMN IF EXISTS scope_key,
--     DROP COLUMN IF EXISTS processing_started_at,
--     DROP COLUMN IF EXISTS claim_id,
--     DROP COLUMN IF EXISTS attempts,
--     DROP COLUMN IF EXISTS max_attempts,
--     DROP COLUMN IF EXISTS next_retry_at,
--     DROP COLUMN IF EXISTS delivery_status;

BEGIN;

-- 1. community_api_keys: preserve workspace scope restriction across relational reloads
ALTER TABLE IF EXISTS public.community_api_keys
  ADD COLUMN IF NOT EXISTS scope_key TEXT;

CREATE INDEX IF NOT EXISTS idx_community_api_keys_comm_scope
  ON public.community_api_keys (community_id, scope_key);

ALTER TABLE IF EXISTS public.community_api_keys ENABLE ROW LEVEL SECURITY;

-- 2. outbound_webhooks: preserve workspace scope restriction across relational reloads
ALTER TABLE IF EXISTS public.outbound_webhooks
  ADD COLUMN IF NOT EXISTS scope_key TEXT;

CREATE INDEX IF NOT EXISTS idx_outbound_webhooks_comm_scope
  ON public.outbound_webhooks (community_id, scope_key);

ALTER TABLE IF EXISTS public.outbound_webhooks ENABLE ROW LEVEL SECURITY;

-- 3. billing_workspaces: persist grace-period window and latest payment event state
ALTER TABLE IF EXISTS public.billing_workspaces
  ADD COLUMN IF NOT EXISTS grace_period_start TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS grace_period_end TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_payment_status TEXT,
  ADD COLUMN IF NOT EXISTS last_payment_event_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_billing_workspaces_grace_end
  ON public.billing_workspaces (grace_period_end)
  WHERE grace_period_end IS NOT NULL;

ALTER TABLE IF EXISTS public.billing_workspaces ENABLE ROW LEVEL SECURITY;

-- 4. scheduled_posts: persist scope restriction, lease claim metadata, retry tracking, and delivery status
ALTER TABLE IF EXISTS public.scheduled_posts
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS claim_id TEXT,
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivery_status JSONB;

-- Normalize any legacy CHECK constraints on scheduled_posts.status safely
DO $$
DECLARE
  rec RECORD;
BEGIN
  IF to_regclass('public.scheduled_posts') IS NOT NULL THEN
    FOR rec IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.scheduled_posts'::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.scheduled_posts DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;

    -- Guard against unexpected pre-existing statuses before adding strict CHECK
    ALTER TABLE public.scheduled_posts
      ADD CONSTRAINT chk_scheduled_posts_status
      CHECK (
        status IN (
          'scheduled',
          'processing',
          'published',
          'partially_published',
          'retry_scheduled',
          'failed',
          'canceled'
        )
      ) NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_scheduled_posts_comm_scope
  ON public.scheduled_posts (community_id, scope_key);

CREATE INDEX IF NOT EXISTS idx_scheduled_posts_retry_due
  ON public.scheduled_posts (status, next_retry_at)
  WHERE status IN ('scheduled', 'retry_scheduled', 'processing');

ALTER TABLE IF EXISTS public.scheduled_posts ENABLE ROW LEVEL SECURITY;

COMMIT;
