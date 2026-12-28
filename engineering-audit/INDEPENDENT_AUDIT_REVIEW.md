# INDEPENDENT_AUDIT_REVIEW.md — Stage 7 Independent Adversarial Pass

> **Transparency Note:** Multi-agent execution is not available in this environment. Accordingly, this independent audit was performed as a **second, adversarial, single-agent pass** using a fresh checklist (`engineering-audit/evidence/adversarial_pass2.txt` + targeted source inspection) without relying on prior summary reports.

## 1. Independent Checklist Evaluated
1. **Unauthenticated endpoints & secret/metadata exposure:** Checked all `GET` / `POST` handlers in `app/api/telegram/poll`, `webhooks/whop`, `discord/interactions`, `discord/connect`, `auth/forgot-password`.
2. **Persistence result checking (`persistDatabaseNow`):** Grepped every call site across `app/api/` and `lib/services/` (57 sites logged in `db_sync_and_callsite_audit.txt`).
3. **Silent failure swallowing (`.catch(() => {})`):** Separated benign best-effort DM/notification dispatches from critical persistence/deletion paths.
4. **Numeric/currency/pricing truthfulness:** Inspected `lib/db/supabase.ts`, `lib/services/subscriptionService.ts`, `app/api/billing/subscription/route.ts`, and `components/PricingPlansSection.tsx`.
5. **Auth & session cryptography:** Inspected `lib/services/auth.ts` (`scryptSync`, random salt, `timingSafeEqual`, 32-byte SHA-256 hashed session tokens, `httpOnly`/`secure`/`sameSite` cookies).
6. **External-identity binding & OAuth state binding:** Inspected `app/api/data/route.ts` (`link_platform`), `app/api/discord/callback/route.ts`, and `app/api/auth/telegram/entry/route.ts`.

## 2. New Findings Discovered Specifically in Pass 2 (Beyond Pass 1 & Prior Reports)
| Finding | Pass 2 Discovery | Severity | Action |
| --- | --- | --- | --- |
| `F-NEW-11` | `app/api/discord/connect/route.ts:365` ignored `persistDatabaseNow` return value before returning `success: true` | MEDIUM | Fixed in Stage 8 (`503` on `!ok`) |
| `F-NEW-12` | `app/api/auth/forgot-password/route.ts:34` ignored `persistDatabaseNow` return value before returning success | LOW | Fixed in Stage 8 (`503` on `!ok`) |
| `F-NEW-13` | `app/api/billing/subscription/route.ts:261-268` still emits an uncorrelatable `GET.checkout.checkoutUrl` using query params (even though UI correctly calls `POST create_checkout`) | MEDIUM | Logged open for compatibility review |
| `F-NEW-14` | `subscriptions` upsert uses `onConflict: 'id'` while migration `20261226` creates an expression unique index `ON (community_id, COALESCE(scope_key, 'community:' || community_id))` | MEDIUM | Logged open; diagnostic query required before live migration |
| `F-NEW-15` | Fire-and-forget `.catch(() => {})` on remote deletes (`deleteUserFromSupabase`, `deleteWebhookFromSupabase`, `deleteBotConversationStateFromSupabase`, `deleteCommunityConnectionFromSupabase`) | LOW | Logged open (privacy/stale-data risk) |

## 3. Pass 1 vs Pass 2 Comparison
- **Pass 1 (Initial Protocol Scan & Targeted Reads):** Found `F-NEW-01` through `F-NEW-10d` (unverified `link_platform`, unchecked `persistDatabaseNow` in Telegram entry / checkout / `delete_account`, `Number(null) -> 0` in `supabase.ts`, unauthenticated `GET /api/telegram/poll`, Discord substring community match, Pricing UI `'USD'`/live-price history fallback, relational sync gap, duplicate ESLint config/version skew/dual lockfiles).
- **Pass 2 (Adversarial Blind-Spot Hunt):** Added `F-NEW-11` through `F-NEW-15`, confirmed `lib/services/auth.ts` password/session cryptography is sound, confirmed Discord Ed25519 signature verification (`verifyKey` + Web Crypto fallback) is sound, and verified zero XSS/eval/hardcoded secret patterns in static scan.

## 4. Remaining Adversarial Questions (Not Fully Testable in Sandbox)
1. **Race conditions under real PostgreSQL concurrency:** `record_workspace_monthly_active_member`, `grant_personal_credits_atomic`, `reserve_personal_credits_atomic`, and `refund_personal_credits_atomic` use `pg_advisory_xact_lock` / `FOR UPDATE`, which are structurally sound but **cannot be load-tested** without a live Postgres instance.
2. **Pause-flag enforcement on OAuth entry:** `app/api/discord/callback/route.ts` and `app/api/auth/telegram/entry/route.ts` do not check `isExternalConnectionPausedForCommunity` before syncing memberships/MAM (bot interaction handlers do enforce it).
3. **Monolith testability:** Large files (`store.ts`, `telegramBotProcessor.ts`, `app/api/data/route.ts`, `app/api/discord/interactions/route.ts`) harbor residual uninspected branches (178 files marked `NOT_REVIEWED` in `FILE_COVERAGE.md`).
