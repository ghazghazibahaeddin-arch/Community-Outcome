# DATABASE_MIGRATION_REPORT.md — Stages 2C & 8

## 1. Migrations Present (`supabase/migrations/`)
| Migration | Status in Sandbox | Review Status |
| --- | --- | --- |
| `20261101_init_schema.sql` | NOT APPLIED (no live DB) | `NOT_REVIEWED` |
| `20261120_production_authoritative_rls.sql` | NOT APPLIED | `NOT_REVIEWED` (grant checks verified via grep) |
| `20261128_bot_states_and_logs.sql` | NOT APPLIED | `NOT_REVIEWED` (REVOKE verified via grep) |
| `20261129_member_identity_discovery_routing.sql` | NOT APPLIED | `NOT_REVIEWED` (REVOKE verified via grep) |
| `20261201_telegram_widget_hashed_sessions.sql` | NOT APPLIED | `NOT_REVIEWED` |
| `20261203_billing_workspaces_mam_whop.sql` | NOT APPLIED | `NOT_REVIEWED` |
| `20261208_fix_service_role_table_grants.sql` | NOT APPLIED | `NOT_REVIEWED` (grants verified via grep) |
| `20261216_community_experience.sql` | NOT APPLIED | `NOT_REVIEWED` (REVOKE/GRANT verified via grep) |
| `20261224_consolidated_growth_and_workspace_billing.sql` | NOT APPLIED | `NOT_REVIEWED` (static check passes in `verify_full_acceptance.mjs`) |
| `20261225_canonical_billing_mam_credits_repair.sql` | NOT APPLIED | `REVIEWED_LINE_BY_LINE` (609 lines) |
| `20261226_multi_scope_subscriptions_sync.sql` | NOT APPLIED | `REVIEWED_LINE_BY_LINE` (94 lines) |
| `20261227_scope_keys_grace_and_scheduled_lease.sql` | NOT APPLIED (added Round 2) | `AUTHORED_AND_STATIC_VERIFIED` (idempotent `ADD COLUMN IF NOT EXISTS`, indexes, `chk_scheduled_posts_status`, RLS enabled, rollback comment) |

No destructive schema changes or edits to historical migrations (`20261101`–`20261226`) were made. Forward-only migration `20261227_scope_keys_grace_and_scheduled_lease.sql` was authored in Round 2 but **not yet applied** because no live Supabase database credentials exist in this environment (`supabaseConfigured: false`).

## 2. Detailed Line-by-Line Audit of `20261225` & `20261226`
### Positives Verified
- Both migrations are **forward-only and idempotent** (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `BEGIN ... COMMIT`, rollback guide in comments).
- **RLS enabled** on `subscriptions`, `payment_webhook_events`, `pending_checkouts`, `personal_credit_transactions`, and `personal_usage_events`.
- **RPC execution grants locked down:** All 6 `SECURITY DEFINER` RPCs in `20261225` (`record_workspace_monthly_active_member`, `grant_personal_credits_atomic`, `reserve_personal_credits_atomic`, `commit_personal_credits_atomic`, `refund_personal_credits_atomic`, `check_and_record_personal_usage_atomic`) explicitly `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role`.
- `record_workspace_monthly_active_member` uses `pg_advisory_xact_lock` keyed strictly on `(workspace_id, month_key, scope_key)`, deduplicates strictly within scope, upgrades external identities without inflating counts, and returns `entry_id`.
- Credit ledger balance math (`reserve_personal_credits_atomic` sums `status IN ('granted', 'reserved', 'committed')` while `refund_personal_credits_atomic` marks the original row `refunded` and inserts an offsetting `refunded` row) stays balanced.
- `payment_webhook_events` enforces `uq_webhook_events_provider_event_id` on `(provider, event_id)`.
- `pending_checkouts` constraint updated to permit `'invalidated'` + `invalidated_reason`.

### Confirmed Sync / Schema Risks
1. **`F-NEW-04` (FIXED in TS):** `lib/db/supabase.ts:1813` previously coerced `amountUsd: null` -> `0` on `payment_webhook_events.amount_usd` via `Number.isFinite(Number(...))`. Now strictly preserves SQL `NULL`.
2. **`F-NEW-09` (FIXED in Round 2 — Migration `20261227` authored, not yet applied live):**
   - Added `scope_key` (+ indexes) to `public.community_api_keys` and `public.outbound_webhooks` and wired both upsert and hydration in `lib/db/supabase.ts` (prevents scoped API keys from widening to community-wide on reload).
   - Added `grace_period_start`, `grace_period_end`, `last_payment_status`, `last_payment_event_at` to `public.billing_workspaces` and wired upsert, hydration, and `mergePreferNewer` preserveFields.
   - Added `scope_key`, `processing_started_at`, `claim_id`, `attempts`, `max_attempts`, `next_retry_at`, `delivery_status`, and safe `chk_scheduled_posts_status` `NOT VALID` constraint to `public.scheduled_posts` and wired upsert and hydration.
3. **`F-NEW-14` (OPEN — Pre-Migration Check Required):** `subscriptions` upsert uses `onConflict: 'id'` while `20261226` installs an expression unique index `ON public.subscriptions (community_id, COALESCE(scope_key, 'community:' || community_id))`. Run the duplicate-detection query included at the bottom of `20261226` on staging/production BEFORE applying to avoid `23505` collisions between legacy and new subscription row IDs.
4. **Remote Delete Consistency (`F-NEW-15`, FIXED in Round 2):** All 5 delete helpers in `lib/db/supabase.ts` now inspect PostgREST `{ error }` and return `SupabaseDeleteResult` (`{ ok, error }`); `deleteUserFromSupabase` also deletes `external_auth_accounts` explicitly; `delete_account` and `unlink_platform` await remote deletion BEFORE local mutation or cookie clearing (`503` on failure); secondary fire-and-forget deletes log failures instead of silent `.catch(() => {})`.

## 3. Required Production Rollout Order (External)
1. Back up live Supabase database (point-in-time snapshot).
2. Run pre-flight duplicate query for `(community_id, scope_key)` on `public.subscriptions`.
3. Apply migrations in chronological order (`20261101` through `20261227`) against **staging** first.
4. Verify `GET /api/health?probe=ready` returns `supabaseConnected: true` and `supabaseSchemaReady: true`.
5. Run RLS smoke check with `anon` key (confirm 0 access to private tables/RPCs) and concurrency tests on MAM/credits RPCs against staging.
