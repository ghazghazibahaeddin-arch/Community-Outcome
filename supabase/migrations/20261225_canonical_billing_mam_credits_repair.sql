-- =============================================================================
-- Migration: 20261225_canonical_billing_mam_credits_repair.sql
-- Purpose: Forward-only idempotent repair migration for:
--   1) Strict per-scope columns & indexes on subscriptions, payment_webhook_events,
--      and pending_checkouts (including 'invalidated' status + reason).
--   2) Scoped atomic MAM RPC (`record_workspace_monthly_active_member`) locking,
--      deduplicating, upgrading, and counting STRICTLY by (workspace_id, month_key, scope_key)
--      and returning `entry_id`.
--   3) Atomic personal credit & usage RPCs (`grant_personal_credits_atomic`,
--      `reserve_personal_credits_atomic`, `commit_personal_credits_atomic`,
--      `refund_personal_credits_atomic`, `check_and_record_personal_usage_atomic`).
--   4) RLS enforcement & service_role-only execution grants.
--
-- Note: Never modifies prior migrations. Safe to re-run (idempotent).
-- Rollback instructions are provided in comments at the bottom of this file.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Subscriptions: explicit provider IDs, grace bounds, cancellation timestamps,
--    and minor-unit historical payment amounts.
-- -----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.subscriptions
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

-- -----------------------------------------------------------------------------
-- 2. Payment Webhook Events: separate provider entity IDs & exact minor units
-- -----------------------------------------------------------------------------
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
  ADD COLUMN IF NOT EXISTS payment_status text;

CREATE INDEX IF NOT EXISTS idx_webhook_events_tenant_scope
  ON public.payment_webhook_events (community_id, scope_key, received_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_webhook_events_provider_event_id
  ON public.payment_webhook_events (provider, event_id);

-- -----------------------------------------------------------------------------
-- 3. Pending Checkouts: allow 'invalidated' status and store invalidated_reason
-- -----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.pending_checkouts
  ADD COLUMN IF NOT EXISTS invalidated_reason text,
  ADD COLUMN IF NOT EXISTS scope_key text;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.pending_checkouts'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.pending_checkouts DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

ALTER TABLE IF EXISTS public.pending_checkouts
  ADD CONSTRAINT chk_pending_checkouts_status
  CHECK (status IN ('pending', 'completed', 'expired', 'failed', 'invalidated'));

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_scope_lookup
  ON public.pending_checkouts (community_id, scope_key, status, expires_at);

-- -----------------------------------------------------------------------------
-- 4. Monthly Active Members Ledger: scope index & canonical scoped atomic RPC
-- -----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.monthly_active_members_ledger
  ADD COLUMN IF NOT EXISTS scope_key text;

CREATE INDEX IF NOT EXISTS idx_mam_ledger_ws_month_scope
  ON public.monthly_active_members_ledger (workspace_id, month_key, scope_key);

CREATE OR REPLACE FUNCTION public.record_workspace_monthly_active_member(
  p_workspace_id text,
  p_owner_user_id text,
  p_month_key text,
  p_identity_key text,
  p_user_id text DEFAULT NULL,
  p_platform text DEFAULT 'web',
  p_external_user_id text DEFAULT NULL,
  p_community_id text DEFAULT NULL,
  p_max_mam integer DEFAULT 50,
  p_scope_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_scope_key text;
  v_existing record;
  v_current_count integer;
  v_entry_id text;
  v_lock_key bigint;
BEGIN
  IF p_workspace_id IS NULL OR p_month_key IS NULL OR p_identity_key IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'newly_counted', false,
      'already_counted', false,
      'current_count', 0,
      'reason', 'invalid_arguments'
    );
  END IF;

  -- Owner is always exempt from MAM counts
  IF p_user_id IS NOT NULL AND p_owner_user_id IS NOT NULL AND p_user_id = p_owner_user_id THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'newly_counted', false,
      'already_counted', false,
      'current_count', 0,
      'reason', 'owner_exempt'
    );
  END IF;

  v_scope_key := COALESCE(
    NULLIF(TRIM(p_scope_key), ''),
    CASE WHEN p_community_id IS NOT NULL AND TRIM(p_community_id) <> '' THEN 'community:' || TRIM(p_community_id) ELSE '' END
  );

  -- Lock strictly on (workspace_id, month_key, scope_key) so sibling scopes never collide
  v_lock_key := hashtextextended(p_workspace_id || '|' || p_month_key || '|' || v_scope_key, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Deduplicate strictly within the same (workspace_id, month_key, scope_key)
  SELECT id, identity_key, user_id
    INTO v_existing
    FROM public.monthly_active_members_ledger
   WHERE workspace_id = p_workspace_id
     AND month_key = p_month_key
     AND COALESCE(scope_key, CASE WHEN community_id IS NOT NULL THEN 'community:' || community_id ELSE '' END) = v_scope_key
     AND (
       identity_key = p_identity_key
       OR (p_user_id IS NOT NULL AND user_id = p_user_id)
       OR (p_external_user_id IS NOT NULL AND platform = p_platform AND external_user_id = p_external_user_id)
     )
   LIMIT 1;

  IF FOUND THEN
    -- Upgrade external-only identity row to canonical user:<id> without increasing count
    IF p_user_id IS NOT NULL AND (v_existing.user_id IS NULL OR v_existing.identity_key <> ('user:' || p_user_id)) THEN
      UPDATE public.monthly_active_members_ledger
         SET user_id = p_user_id,
             identity_key = 'user:' || p_user_id,
             last_seen_at = now()
       WHERE id = v_existing.id;
    ELSE
      UPDATE public.monthly_active_members_ledger
         SET last_seen_at = now()
       WHERE id = v_existing.id;
    END IF;

    SELECT COUNT(DISTINCT identity_key)::integer
      INTO v_current_count
      FROM public.monthly_active_members_ledger
     WHERE workspace_id = p_workspace_id
       AND month_key = p_month_key
       AND COALESCE(scope_key, CASE WHEN community_id IS NOT NULL THEN 'community:' || community_id ELSE '' END) = v_scope_key;

    RETURN jsonb_build_object(
      'allowed', true,
      'newly_counted', false,
      'already_counted', true,
      'current_count', v_current_count,
      'entry_id', v_existing.id
    );
  END IF;

  SELECT COUNT(DISTINCT identity_key)::integer
    INTO v_current_count
    FROM public.monthly_active_members_ledger
   WHERE workspace_id = p_workspace_id
     AND month_key = p_month_key
     AND COALESCE(scope_key, CASE WHEN community_id IS NOT NULL THEN 'community:' || community_id ELSE '' END) = v_scope_key;

  IF v_current_count >= GREATEST(0, COALESCE(p_max_mam, 0)) THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'newly_counted', false,
      'already_counted', false,
      'current_count', v_current_count,
      'reason', 'mam_limit_reached'
    );
  END IF;

  v_entry_id := 'mam_' || encode(gen_random_bytes(8), 'hex');
  INSERT INTO public.monthly_active_members_ledger (
    id,
    workspace_id,
    month_key,
    identity_key,
    user_id,
    platform,
    external_user_id,
    community_id,
    scope_key,
    first_seen_at,
    last_seen_at
  ) VALUES (
    v_entry_id,
    p_workspace_id,
    p_month_key,
    p_identity_key,
    p_user_id,
    COALESCE(p_platform, 'web'),
    p_external_user_id,
    p_community_id,
    NULLIF(v_scope_key, ''),
    now(),
    now()
  );

  RETURN jsonb_build_object(
    'allowed', true,
    'newly_counted', true,
    'already_counted', false,
    'current_count', v_current_count + 1,
    'entry_id', v_entry_id
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Atomic Personal Credits & Usage Tables / RPCs (strictly separated from workspace billing)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.personal_credit_transactions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  amount integer NOT NULL,
  type text NOT NULL CHECK (type IN ('grant', 'reserve', 'commit', 'refund', 'expire')),
  status text NOT NULL CHECK (status IN ('granted', 'reserved', 'committed', 'refunded', 'expired')),
  source text NOT NULL,
  related_action text,
  idempotency_key text NOT NULL UNIQUE,
  expires_at timestamptz,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_personal_credit_tx_user
  ON public.personal_credit_transactions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.personal_usage_events (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  metric text NOT NULL,
  period_key text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_personal_usage_user_metric_period
  ON public.personal_usage_events (user_id, metric, period_key);

ALTER TABLE public.personal_credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_usage_events ENABLE ROW LEVEL SECURITY;

-- Strict idempotent grant RPC binding idempotency_key to (user_id, amount, source, related_action)
CREATE OR REPLACE FUNCTION public.grant_personal_credits_atomic(
  p_id text,
  p_user_id text,
  p_amount integer,
  p_source text,
  p_idempotency_key text,
  p_related_action text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL,
  p_meta jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_amount', 'error', 'Grant amount must be positive');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('credit_idem|' || p_idempotency_key, 0));

  SELECT * INTO v_existing
    FROM public.personal_credit_transactions
   WHERE idempotency_key = p_idempotency_key
   LIMIT 1;

  IF FOUND THEN
    IF v_existing.user_id <> p_user_id
       OR v_existing.type <> 'grant'
       OR v_existing.amount <> p_amount
       OR v_existing.source <> p_source
       OR COALESCE(v_existing.related_action, '') <> COALESCE(p_related_action, '') THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'idempotency_conflict',
        'error', 'Idempotency key already bound to a different grant payload'
      );
    END IF;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'transaction', to_jsonb(v_existing));
  END IF;

  INSERT INTO public.personal_credit_transactions (
    id, user_id, amount, type, status, source, related_action, idempotency_key, expires_at, meta
  ) VALUES (
    p_id, p_user_id, p_amount, 'grant', 'granted', p_source, p_related_action, p_idempotency_key, p_expires_at, COALESCE(p_meta, '{}'::jsonb)
  )
  RETURNING * INTO v_existing;

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'transaction', to_jsonb(v_existing));
END;
$$;

-- Strict atomic reserve RPC locking on user_id
CREATE OR REPLACE FUNCTION public.reserve_personal_credits_atomic(
  p_id text,
  p_user_id text,
  p_cost integer,
  p_source text,
  p_related_action text,
  p_idempotency_key text,
  p_meta jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
  v_balance integer;
BEGIN
  IF p_cost IS NULL OR p_cost < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_amount', 'error', 'Cost must be non-negative');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('credit_user|' || p_user_id, 0));

  SELECT * INTO v_existing
    FROM public.personal_credit_transactions
   WHERE idempotency_key = p_idempotency_key
   LIMIT 1;

  IF FOUND THEN
    IF v_existing.user_id <> p_user_id
       OR v_existing.type NOT IN ('reserve', 'commit')
       OR ABS(v_existing.amount) <> p_cost
       OR COALESCE(v_existing.related_action, '') <> COALESCE(p_related_action, '') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'idempotency_conflict', 'error', 'Idempotency key mismatch');
    END IF;
    IF v_existing.status = 'refunded' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'reservation_refunded', 'error', 'Reservation already refunded');
    END IF;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'reservation', to_jsonb(v_existing));
  END IF;

  SELECT COALESCE(SUM(amount), 0)::integer
    INTO v_balance
    FROM public.personal_credit_transactions
   WHERE user_id = p_user_id
     AND status IN ('granted', 'reserved', 'committed')
     AND (expires_at IS NULL OR expires_at > now());

  IF v_balance < p_cost THEN
    RETURN jsonb_build_object('ok', false, 'code', 'insufficient_credits', 'error', 'Insufficient credits');
  END IF;

  INSERT INTO public.personal_credit_transactions (
    id, user_id, amount, type, status, source, related_action, idempotency_key, meta
  ) VALUES (
    p_id, p_user_id, -p_cost, 'reserve', 'reserved', p_source, p_related_action, p_idempotency_key, COALESCE(p_meta, '{}'::jsonb)
  )
  RETURNING * INTO v_existing;

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'reservation', to_jsonb(v_existing));
END;
$$;

-- Strict commit RPC: rejects refunded/non-reserved rows
CREATE OR REPLACE FUNCTION public.commit_personal_credits_atomic(p_reservation_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx record;
BEGIN
  SELECT * INTO v_tx
    FROM public.personal_credit_transactions
   WHERE id = p_reservation_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Reservation not found');
  END IF;

  IF v_tx.type = 'commit' AND v_tx.status = 'committed' THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'transaction', to_jsonb(v_tx));
  END IF;

  IF v_tx.type <> 'reserve' OR v_tx.status <> 'reserved' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_transition', 'error', 'Cannot commit transaction in current state');
  END IF;

  UPDATE public.personal_credit_transactions
     SET type = 'commit',
         status = 'committed',
         updated_at = now()
   WHERE id = p_reservation_id
   RETURNING * INTO v_tx;

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'transaction', to_jsonb(v_tx));
END;
$$;

-- Strict refund RPC: only reserve/commit rows may be refunded; idempotent on repeat
CREATE OR REPLACE FUNCTION public.refund_personal_credits_atomic(
  p_reservation_id text,
  p_refund_id text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx record;
  v_refund record;
  v_refund_key text;
BEGIN
  SELECT * INTO v_tx
    FROM public.personal_credit_transactions
   WHERE id = p_reservation_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Transaction not found');
  END IF;

  IF v_tx.type NOT IN ('reserve', 'commit') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_transition', 'error', 'Only reserve or commit transactions can be refunded');
  END IF;

  v_refund_key := 'refund:' || v_tx.id;

  SELECT * INTO v_refund
    FROM public.personal_credit_transactions
   WHERE idempotency_key = v_refund_key
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'transaction', to_jsonb(v_refund));
  END IF;

  UPDATE public.personal_credit_transactions
     SET status = 'refunded',
         updated_at = now(),
         meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('refundReason', p_reason)
   WHERE id = v_tx.id;

  INSERT INTO public.personal_credit_transactions (
    id, user_id, amount, type, status, source, related_action, idempotency_key, meta
  ) VALUES (
    p_refund_id,
    v_tx.user_id,
    ABS(v_tx.amount),
    'refund',
    'refunded',
    v_tx.source,
    'Refund: ' || COALESCE(v_tx.related_action, '') || ' (' || p_reason || ')',
    v_refund_key,
    jsonb_build_object('originalReservationId', v_tx.id, 'reason', p_reason)
  )
  RETURNING * INTO v_refund;

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'transaction', to_jsonb(v_refund));
END;
$$;

-- Atomic personal usage limit check + record RPC
CREATE OR REPLACE FUNCTION public.check_and_record_personal_usage_atomic(
  p_id text,
  p_user_id text,
  p_metric text,
  p_period_key text,
  p_limit integer,
  p_amount integer DEFAULT 1,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used integer;
  v_existing record;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_amount', 'error', 'Usage amount must be positive');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('usage|' || p_user_id || '|' || p_metric || '|' || p_period_key, 0));

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
      FROM public.personal_usage_events
     WHERE idempotency_key = p_idempotency_key
     LIMIT 1;
    IF FOUND THEN
      SELECT COALESCE(SUM(amount), 0)::integer INTO v_used
        FROM public.personal_usage_events
       WHERE user_id = p_user_id AND metric = p_metric AND period_key = p_period_key;
      RETURN jsonb_build_object('ok', true, 'duplicate', true, 'used', v_used, 'limit', p_limit);
    END IF;
  END IF;

  SELECT COALESCE(SUM(amount), 0)::integer INTO v_used
    FROM public.personal_usage_events
   WHERE user_id = p_user_id AND metric = p_metric AND period_key = p_period_key;

  IF (v_used + p_amount) > p_limit THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'usage_limit_exceeded',
      'used', v_used,
      'limit', p_limit,
      'error', 'Personal usage limit reached for this period'
    );
  END IF;

  INSERT INTO public.personal_usage_events (id, user_id, metric, period_key, amount, idempotency_key)
  VALUES (p_id, p_user_id, p_metric, p_period_key, p_amount, p_idempotency_key);

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'used', v_used + p_amount, 'limit', p_limit);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Strict RPC Grants: service_role ONLY (no PUBLIC / anon / authenticated)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.record_workspace_monthly_active_member(text, text, text, text, text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_workspace_monthly_active_member(text, text, text, text, text, text, text, text, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.grant_personal_credits_atomic(text, text, integer, text, text, text, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_personal_credits_atomic(text, text, integer, text, text, text, timestamptz, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.reserve_personal_credits_atomic(text, text, integer, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_personal_credits_atomic(text, text, integer, text, text, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.commit_personal_credits_atomic(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_personal_credits_atomic(text) TO service_role;

REVOKE ALL ON FUNCTION public.refund_personal_credits_atomic(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_personal_credits_atomic(text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.check_and_record_personal_usage_atomic(text, text, text, text, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_record_personal_usage_atomic(text, text, text, text, integer, integer, text) TO service_role;

COMMIT;

-- =============================================================================
-- Rollback Reference (manual execution only if needed):
--   DROP FUNCTION IF EXISTS public.check_and_record_personal_usage_atomic(text, text, text, text, integer, integer, text);
--   DROP FUNCTION IF EXISTS public.refund_personal_credits_atomic(text, text, text);
--   DROP FUNCTION IF EXISTS public.commit_personal_credits_atomic(text);
--   DROP FUNCTION IF EXISTS public.reserve_personal_credits_atomic(text, text, integer, text, text, text, jsonb);
--   DROP FUNCTION IF EXISTS public.grant_personal_credits_atomic(text, text, integer, text, text, text, timestamptz, jsonb);
--   DROP TABLE IF EXISTS public.personal_usage_events;
--   DROP TABLE IF EXISTS public.personal_credit_transactions;
--   DROP INDEX IF EXISTS idx_mam_ledger_ws_month_scope;
--   DROP INDEX IF EXISTS idx_pending_checkouts_scope_lookup;
--   DROP INDEX IF EXISTS idx_webhook_events_tenant_scope;
--   DROP INDEX IF EXISTS uq_webhook_events_provider_event_id;
--   ALTER TABLE public.pending_checkouts DROP CONSTRAINT IF EXISTS chk_pending_checkouts_status;
--   (Restore prior 20261224 function definition if rolling back.)
-- =============================================================================
