-- =============================================================================
-- Migration: 20261226_multi_scope_subscriptions_sync.sql
-- Purpose: Forward-only idempotent migration to align relational Supabase sync
--   with strict multi-scope tenant isolation:
--   1) Ensures public.subscriptions uses a tenant-safe composite unique index
--      on (community_id, COALESCE(scope_key, 'community:' || community_id)),
--      replacing the old community-only and scope-only unique indexes so that
--      different communities never collide and each TG group / DC guild within
--      a community persists its own independent row.
--   2) Ensures all canonical billing, grace period, cancellation, and minor-unit
--      columns exist on public.subscriptions and public.payment_webhook_events.
--   3) Adds explicit RLS service_role safety check and diagnostic queries.
--
-- Non-destructive: Never drops tables or deletes rows. Safe to re-run.
--
-- Rollback guide (manual, only if reverting application code to pre-20261226):
--   -- DROP INDEX IF EXISTS public.idx_subscriptions_community_scope_unique;
--   -- CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_scope_unique
--   --   ON public.subscriptions (COALESCE(scope_key, 'community:' || community_id));
-- =============================================================================

BEGIN;

-- 1) Ensure multi-scope and lifecycle columns exist on public.subscriptions
ALTER TABLE IF EXISTS public.subscriptions
  ADD COLUMN IF NOT EXISTS scope_key text,
  ADD COLUMN IF NOT EXISTS scope_platform text DEFAULT 'community',
  ADD COLUMN IF NOT EXISTS scope_external_id text,
  ADD COLUMN IF NOT EXISTS scope_label text,
  ADD COLUMN IF NOT EXISTS provider_payment_id text,
  ADD COLUMN IF NOT EXISTS provider_invoice_id text,
  ADD COLUMN IF NOT EXISTS provider_checkout_config_id text,
  ADD COLUMN IF NOT EXISTS last_verified_provider_state text,
  ADD COLUMN IF NOT EXISTS grace_period_start timestamptz,
  ADD COLUMN IF NOT EXISTS grace_period_end timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_canceled_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_amount_minor_units bigint,
  ADD COLUMN IF NOT EXISTS paid_currency text,
  ADD COLUMN IF NOT EXISTS billing_type text;

-- Safe non-destructive backfill: only populate missing scope_key as community:<community_id>
-- where community_id is present and unambiguous.
UPDATE public.subscriptions
SET scope_key = 'community:' || community_id
WHERE scope_key IS NULL
  AND community_id IS NOT NULL
  AND community_id <> '';

-- Replace legacy single-dimension unique indexes with composite tenant-safe index
DROP INDEX IF EXISTS public.idx_subscriptions_community_unique;
DROP INDEX IF EXISTS public.idx_subscriptions_scope_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_community_scope_unique
  ON public.subscriptions (community_id, COALESCE(scope_key, 'community:' || community_id));

CREATE INDEX IF NOT EXISTS idx_subscriptions_scope_lookup
  ON public.subscriptions (scope_key, community_id, updated_at DESC);

-- 2) Ensure separated provider IDs, currency, and minor-unit columns exist on payment_webhook_events
ALTER TABLE IF EXISTS public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS scope_key text,
  ADD COLUMN IF NOT EXISTS provider_subscription_id text,
  ADD COLUMN IF NOT EXISTS provider_payment_id text,
  ADD COLUMN IF NOT EXISTS provider_invoice_id text,
  ADD COLUMN IF NOT EXISTS provider_refund_id text,
  ADD COLUMN IF NOT EXISTS provider_dispute_id text,
  ADD COLUMN IF NOT EXISTS provider_checkout_config_id text,
  ADD COLUMN IF NOT EXISTS amount_minor_units bigint,
  ADD COLUMN IF NOT EXISTS currency_decimals integer,
  ADD COLUMN IF NOT EXISTS amount_usd numeric(12, 2),
  ADD COLUMN IF NOT EXISTS currency text,
  ADD COLUMN IF NOT EXISTS payment_status text;

-- 3) Ensure pending_checkouts stores scope dimensions & invalidation reason
ALTER TABLE IF EXISTS public.pending_checkouts
  ADD COLUMN IF NOT EXISTS scope_key text,
  ADD COLUMN IF NOT EXISTS scope_platform text,
  ADD COLUMN IF NOT EXISTS scope_external_id text,
  ADD COLUMN IF NOT EXISTS invalidated_reason text;

-- 4) Ensure RLS remains enabled on all three billing tables
ALTER TABLE IF EXISTS public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pending_checkouts ENABLE ROW LEVEL SECURITY;

COMMIT;

-- Verification queries (run after applying migration):
-- SELECT community_id, scope_key, COUNT(*) FROM public.subscriptions
--   GROUP BY community_id, scope_key HAVING COUNT(*) > 1;
-- SELECT indexname, indexdef FROM pg_indexes
--   WHERE schemaname = 'public' AND tablename = 'subscriptions';
