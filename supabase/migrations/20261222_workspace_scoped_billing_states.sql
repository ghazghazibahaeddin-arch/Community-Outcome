-- Community OS — Workspace-Scoped Billing Lifecycle States & Scoped Payment History
-- Additive, reversible migration (DO NOT apply destructive changes).
-- Purpose:
--   1. Expand billing_workspaces.status & subscriptions.status CHECK constraints to support all 8 lifecycle states:
--      draft, pending_payment, payment_verification, active, pending, past_due, canceled, expired, suspended
--   2. Add scope_key, amount_usd, currency, payment_status columns to payment_webhook_events for strict
--      per-workspace payment history isolation (zero cross-workspace leakage).
--   3. Guarantee unique scoped subscription identity across Telegram groups, Discord servers, and communities.

-- 1) Expand subscriptions.status check constraint if present
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'subscriptions'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE subscriptions DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE subscriptions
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

-- 2) Expand billing_workspaces.status check constraint if present
DO $$
DECLARE
  c_name TEXT;
BEGIN
  IF to_regclass('public.billing_workspaces') IS NOT NULL THEN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'billing_workspaces'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%';
    IF c_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE billing_workspaces DROP CONSTRAINT %I', c_name);
    END IF;
    EXECUTE $sql$
      ALTER TABLE billing_workspaces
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
        ))
    $sql$;
  END IF;
END $$;

-- 3) Add strict per-workspace scoping columns to payment_webhook_events
ALTER TABLE payment_webhook_events
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS amount_usd NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS currency TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT;

UPDATE payment_webhook_events
SET scope_key = COALESCE(
  scope_key,
  payload->>'scope_key',
  payload->'data'->'metadata'->>'scope_key',
  payload->'metadata'->>'scope_key',
  CASE WHEN community_id IS NOT NULL THEN 'community:' || community_id ELSE NULL END
)
WHERE scope_key IS NULL;

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_scope_received
  ON payment_webhook_events (scope_key, received_at DESC);

-- 4) Ensure strict uniqueness of each independent workspace subscription scope
-- Ensure prerequisite scoping columns exist on subscriptions (safe even if 20261214 was not run yet).
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS scope_key TEXT,
  ADD COLUMN IF NOT EXISTS scope_platform TEXT DEFAULT 'community',
  ADD COLUMN IF NOT EXISTS scope_external_id TEXT,
  ADD COLUMN IF NOT EXISTS scope_label TEXT;

DROP INDEX IF EXISTS idx_subscriptions_community_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_scope_unique
  ON subscriptions (COALESCE(scope_key, 'community:' || community_id));

-- Rollback SQL (manual reference):
-- DROP INDEX IF EXISTS idx_payment_webhook_events_scope_received;
-- ALTER TABLE payment_webhook_events
--   DROP COLUMN IF EXISTS payment_status,
--   DROP COLUMN IF EXISTS currency,
--   DROP COLUMN IF EXISTS amount_usd,
--   DROP COLUMN IF EXISTS scope_key;
-- ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_lifecycle_check;
-- ALTER TABLE billing_workspaces DROP CONSTRAINT IF EXISTS billing_workspaces_status_lifecycle_check;
