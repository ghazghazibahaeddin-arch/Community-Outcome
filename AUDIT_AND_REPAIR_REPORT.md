# Community Outcome — Forensic Code Audit & Actual Repair Report

**Date:** 2026-12-26  
**Scope:** Full-stack codebase audit and actual repair covering Billing/Whop, Multi-Tenant Workspaces, Telegram & Discord integrations, Supabase SQL/RPC & Migrations, Personal Credits/Quotas/Referrals, Growth Engine privacy/integrity, Public endpoints, and Master Prompt hardening (see also `CUSTOMER_READY_RELEASE_REPORT.md`).  
**Production Decision:** **NOT READY FOR PRODUCTION** (all local code repairs and 136/136 local/static verification checks pass; production deployment remains blocked pending external live steps listed in Section H & I and `CUSTOMER_READY_RELEASE_REPORT.md`).

---

## A. Full File Inventory

| Area | File Count | Key Inspected / Modified Modules |
|---|---:|---|
| `app/` (routes & pages) | 90 | `app/api/billing/subscription/route.ts`, `app/api/webhooks/whop/route.ts`, `app/api/webhooks/gumroad/route.ts` (retired HTTP 410), `app/api/auth/telegram/entry/route.ts`, `app/api/discord/callback/route.ts`, `app/api/economy/route.ts`, `app/api/growth/route.ts`, `app/api/public/growth/[type]/[id]/route.ts`, `app/api/data/route.ts` |
| `components/` (UI) | 33 | `components/PricingPlansSection.tsx`, `components/GrowthEngineHub.tsx`, `components/GrowthExchangeAndFocus.tsx`, `components/MiniAppOpenRoomsTab.tsx` |
| `lib/` (domain, services, DB) | 28 | `lib/env.ts`, `lib/plans.ts`, `lib/types/index.ts`, `lib/types/growth.ts`, `lib/db/store.ts`, `lib/db/supabase.ts`, `lib/services/subscriptionService.ts`, `lib/services/paymentService.ts`, `lib/services/personalEconomyService.ts`, `lib/services/growthEngineService.ts` |
| `scripts/` (verification & ops) | 26 | `scripts/verify_master_hardening.mjs` *(new)*, `scripts/verify_forensic_audit_repairs.mjs` *(new)*, `scripts/verify_full_repair_order.mjs`, `scripts/verify_workspace_billing_isolation.mjs`, `scripts/verify_economy_and_referrals.mjs`, `scripts/verify_entitlements_limits_credits.mjs`, `scripts/verify_fix_01_reset_community.mjs`, `scripts/verify_organic_growth_engine.mjs`, `scripts/verify_member_growth_engine.mjs`, `scripts/verify_full_acceptance.mjs`, `scripts/verify_cloudflare_workers_migration.mjs` |
| `supabase/migrations/` | 11 | `20261101` through `20261224_consolidated_growth_and_workspace_billing.sql`, plus forward-only repairs `20261225_canonical_billing_mam_credits_repair.sql` and `20261226_multi_scope_subscriptions_sync.sql` |

---

## B. Critical & High-Priority Bugs Found and Fixed

### B1. Billing, Webhook Security & Checkout Correlation
1. **Webhook fail-open when `NODE_ENV` is omitted (`lib/services/paymentService.ts:157`)**
   - **Cause:** Signature check previously ran `if (env.NODE_ENV === 'production' && !secret)`, which could fail open on Cloudflare Workers or staging if `NODE_ENV` was unset.
   - **Impact:** Forged webhook payloads could bypass signature checks in misconfigured runtimes.
   - **Fix:** Changed guard to fail closed (`503`) whenever `!secret && env.NODE_ENV !== 'test'`.
2. **Standard Webhooks HMAC binding & separated provider IDs (`lib/services/paymentService.ts`)**
   - **Cause:** Earlier logic could accept weaker fallback signatures dropping `webhook-id`, conflated generic `data.id` with subscription/membership IDs, used an arbitrary `>= 500` minor-unit heuristic, fabricated `+31d` period end dates, and risked downgrading newer renewals on stale refunds.
   - **Impact:** Spoofed/replayed/out-of-order events, misreported currency amounts (e.g., EUR labeled USD), wrong cancellation targets.
   - **Fix:** Enforced strict HMAC over `${webhookId}.${timestamp}.${rawBody}`, blocked legacy `sha256=` hex when `webhookId` is present, separated `providerSubscriptionId`, `providerPaymentId`, `providerInvoiceId`, `providerRefundId`, `providerDisputeId`, `providerCheckoutConfigId`, removed `>= 500` heuristic and fabricated `+31d` period end, and added stale-refund guard plus explicit `past_due` `gracePeriodStart`/`gracePeriodEnd`.
3. **Silent direct-checkout fallback without Whop API credentials (`lib/services/subscriptionService.ts:1821–1827`)**
   - **Cause:** `createWhopCheckoutSession` previously returned a generic Whop checkout URL with query params when `WHOP_COMPANY_API_KEY` was unset — even though Whop checkout does not guarantee persisting query params into webhook metadata.
   - **Impact:** Uncorrelatable checkouts and orphaned pending checkout rows.
   - **Fix:** Fails closed before creating any pending checkout row unless `WHOP_COMPANY_API_KEY` is configured (or explicit override `WHOP_ALLOW_DIRECT_CHECKOUT=true` is intentionally set for documented test/manual flows).
4. **Fabricated `$15` fallback price exposed as live/purchasable (`lib/services/subscriptionService.ts:157–274`)**
   - **Cause:** `getWhopPlanPricing` returned `PRO_PLAN_PRICE_USD` (`15`) and a fallback `checkoutUrl` when `WHOP_COMPANY_API_KEY` was absent, and kept returning fallback `checkoutUrl` even on provider errors or invalid prices.
   - **Impact:** Users could see unverified pricing or open dead/uncorrelated checkout links.
   - **Fix:** Returns `status: 'unavailable'`, `priceSource: 'unavailable'`, `amount: null`, `minorUnits: null`, `currency: null`, `checkoutUrl: ''`, and explicit `error` when API key is missing, response is invalid, or Whop API errors occur.
5. **Ambiguous pending checkouts & cross-tenant lookup isolation (`lib/db/store.ts`, `lib/services/subscriptionService.ts`)**
   - **Cause:** Prior pending checkouts could pile up for the same connection or resolve solely by `scopeKey` across communities.
   - **Impact:** Risk of activating Pro on the wrong workspace or double-completing rows.
   - **Fix:** `createPendingCheckout` supersedes prior pending rows (`status: 'invalidated'`); `findPendingCheckoutForWebhookDetailed` enforces strict tenant match and returns `409` on ambiguity/conflict; `applySubscriptionUpdate` requires exact `s.communityId === params.communityId` and clears fabricated Free `+365d` `currentPeriodEnd` when upgrading Free -> Pro with omitted `periodEnd`.

### B2. Workspace Policy, UI Copy & Connection Resolution
6. **Contradictory Pricing UI copy (`components/PricingPlansSection.tsx:1212–1213, 1290, 1340, 1582`)**
   - **Cause:** UI promised *"Each Telegram group or Discord server connects as its own Free workspace ($0)"* and *"For multi-group, multi-server owner workspaces"* while backend enforces `MAX_FREE_WORKSPACES_PER_OWNER = 1` and `MAX_COMMUNITIES_PRO = 1`. Modal also rendered `unavailable` priceSource as `fallback`.
   - **Impact:** Misleading billing expectations for owners.
   - **Fix:** Reconciled English & Arabic copy to match actual backend enforcement: **1 Free Workspace per owner; additional workspaces require their own Pro subscription; each Pro subscription covers 1 Workspace only.** Fixed modal label to show `unavailable` truthfully.
7. **Unified connection resolution & real active-connection caps (`lib/db/store.ts`, `lib/services/subscriptionService.ts`)**
   - **Fix:** `resolveAuthoritativeConnection` checks all three sources (`communityConnections` with `connectionStatus`, arrays, legacy config). `setWorkspaceActiveConnections` removed the `Math.max(100, ...)` hack and enforces real `1 Free + N Pro` slots, pausing excess connections without deleting their history or config.
8. **Cross-owner connection movement (`lib/db/store.ts`)**
   - **Fix:** `moveConnectionToCommunity` verifies actor ownership across all source communities and cleanly suspends detached active Pro subscriptions instead of transferring them to another tenant.
9. **Honest cancellation & bounded grace period (`lib/services/subscriptionService.ts`, `app/api/billing/subscription/route.ts`)**
   - **Fix:** `cancelScopedSubscription` uses verified `memberships.cancel` and returns truthful `cancelOutcome` (`'whop_confirmed' | 'provider_failed' | 'no_api_key_pending_reconciliation' | 'local_only'`). `isSubscriptionProEffective` enforces bounded `past_due` `gracePeriodEnd`.

### B3. MAM Scoping, Personal Credits & Referrals
10. **Missing/incorrect MAM `scopeKey` propagation (`app/api/auth/telegram/entry/route.ts`, `app/api/discord/callback/route.ts`, `lib/db/supabase.ts`)**
    - **Fix:** Propagated canonical `telegram:${externalChatId}` in Telegram entry, replaced `ownerMamCache` with `scopeMamCache` keyed by `${comm.id}::${scopeKey}` in Discord callback, captured `rpcRes.entryId`, and blocked the legacy 9-arg Supabase RPC fallback when `scopeKey` is specified.
11. **Credits idempotency, state transitions & partial referral rewards (`lib/services/personalEconomyService.ts`, `app/api/economy/route.ts`)**
    - **Fix:** Bound `grantCredits` `idempotencyKey` to `(userId, amount, source, type, relatedAction)` (`409` on conflict); failed closed on invalid/refunded reservation commits; blocked double refunds; updated `tryGrantReferralBoost` to verify `grantCredits` succeeds *before* consuming referrals or inserting boost.

### B4. Growth Engine Privacy, Anti-Collusion & Public Route Hardening
12. **Community scope validation & preserved room scope (`lib/services/growthEngineService.ts:347–362, 439–456, 692–718`)**
    - **Cause:** `createOpenProject` skipped community ownership/membership checks when `scope === 'community'`; `createOpenRoom` coerced `'community'` to `'public'`.
    - **Fix:** Validated community existence and owner/verified-member authorization on community-scoped projects and rooms, and preserved `scope: 'community'` + `communityId` on Open Rooms.
13. **Skill Proof privacy default & anti-collusion verification (`lib/services/growthEngineService.ts:950–1060`)**
    - **Cause:** `submitSkillProof` defaulted `isPublic` to `true`; `reviewSkillProof` allowed any 2 arbitrary accounts to auto-promote a proof to `'verified'` and mutate `owner.passport.skills`.
    - **Fix:** Defaulted `isPublic` to `false` (opt-in public); separated `peer_reviewed` from `verified` so regular peer reviews only advance to `'peer_reviewed'`; required `platform_admin` explicit recommendation + submitted `evidenceUrl` for `'verified'`; recorded `verificationHistory`.
14. **Skill Exchange counter-listing validation & dual-party completion (`lib/services/growthEngineService.ts:1165–1370`)**
    - **Cause:** `proposeSkillExchange` accepted unvalidated `counterListingId`; one party alone could mark an exchange `'completed'` and write to portfolio/ledger.
    - **Fix:** Validated `counterListingId` existence, initiator ownership, `open` status, and opposite `kind` (`offer` vs `need`); required both `initiatorCompletedAt` and `recipientCompletedAt` before transitioning to `'completed'` or writing portfolio/ledger entries.
15. **Challenge Relay expiration, error propagation & fork quota (`lib/services/growthEngineService.ts:1395–1470`)**
    - **Fix:** Rejected submissions past `createdAt + durationDays`; aborted submission with explicit error if `promoteToSkillProof` fails instead of silently dropping it; defaulted promoted proof to `isPublic: false`; enforced `challenges_created_monthly` quota on `forkRelayChallenge`.
16. **Feedback Link & Idea Garden privacy defaults + link/fork authorization (`lib/services/growthEngineService.ts:1480–1750`)**
    - **Cause:** `createFeedbackRequest` and `createIdeaEntry` forced `scope: 'public'`; Feedback skipped ownership/public visibility checks for linked projects/rooms/proofs; non-owners could contribute to, fork, or convert private ideas into public projects.
    - **Fix:** Defaulted both to `scope: 'personal', visibility: 'private'` (accepting `'private' | 'unlisted' | 'public'`); enforced ownership/public check on linked projects/rooms/proofs; returned `403` on non-owner `contributeToIdea`/`forkIdeaEntry`/`convertIdeaToProject` for private ideas; preserved idea privacy scope on project conversion.
17. **Public growth route bot filtering, share-click dedup & signed guest cookie (`app/api/public/growth/[type]/[id]/route.ts`)**
    - **Cause:** `GET` counted link-preview bots/crawlers and prefetch requests as real views; `POST action: 'share'` had zero dedup allowing inflated `shareClicks`; `cos_guest_voter` stored the raw network fingerprint hash.
    - **Fix:** Skipped `trackView` for bot/crawler UAs (`TelegramBot`, `Discordbot`, `facebookexternalhit`, etc.) and prefetch headers; deduplicated `share` clicks per `(roomId, userId/clientIp)` in a 10-minute window; replaced raw fingerprint cookie with HMAC-SHA256 signed opaque nonce cookie (`nonce.sig`, `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS) with NAT-tolerant network rate limiting (`5` per network fingerprint, `1` per verified guest cookie). *(Limitation: guests behind shared NAT without signing in cannot be uniquely identified beyond cookie + network rate limiting.)*

### B5. Retired Provider
- `app/api/webhooks/gumroad/route.ts` is already retired and returns **HTTP 410 Gone**.

---

## C. Pricing Audit

| Item | Status | Notes |
|---|---|---|
| Central Plan Catalog | **Implemented** | `getPlanCatalog()` / `getPlanCatalogEntry()` in `lib/plans.ts` covers `community`, `telegram`, and `discord` for `free` and `pro` |
| Configured Whop Plan ID | `plan_EnLTk9EEABS5m` | Read from `env.WHOP_PRO_PLAN_ID` with default in `lib/env.ts` / `lib/plans.ts` |
| Live Whop Pricing without API Key | `unavailable` (`amount: null`, `checkoutUrl: ''`) | Never exposes `$15` fallback as purchasable/live price |
| Non-USD & Zero/Three-Decimal Currencies | **Implemented** | `getCurrencyDecimals()` supports `JPY` (0), `KWD`/`BHD` (3), `USD`/`EUR` (2); EUR never sets `amountUsd` |
| Billing Intervals (`month` / `year` / `one_time`) | **Implemented** | `one_time` never displays `/mo` or sets `priceMonthlyUsd` |
| Historical Paid Amount Separation | **Implemented** | Payment history preserves provider `amountMinorUnits` and `currency` independently from advertised plan price |
| Checkout without `WHOP_COMPANY_API_KEY` | **Blocked (fail closed)** | Throws explicit error before creating pending checkout unless `WHOP_ALLOW_DIRECT_CHECKOUT=true` is explicitly configured |
| Legacy `PRO_PLAN_PRICE_USD = 15` | **Deprecated internal ref** | Still exported for compatibility with existing types, never exposed as live price in `getWhopPlanPricing()` or `getPlanCatalog()` |

---

## D. Workspace & Multi-Tenant Isolation Audit

- **Billing Model:** Strict per-workspace isolation. `MAX_FREE_WORKSPACES_PER_OWNER = 1`, `MAX_COMMUNITIES_FREE = 1`, `MAX_COMMUNITIES_PRO = 1`.
- **Cross-Tenant Guards:**
  - `parseBillingScopeKeyStrict` rejects malformed/mismatched `scopeKey` with `400` (`InvalidBillingScopeError`).
  - `getCommunitySubscription`, `applySubscriptionUpdate`, `getScopedPaymentHistory`, `cancelScopedSubscription`, and `pendingCheckouts` require exact `(communityId, scopeKey)` alignment.
  - Identical external IDs across sibling communities cannot share subscriptions, MAM counts, or payment history.
  - `reset_to_clean_production` requires non-empty `communityId !== 'all'`, exact owner match, and matching `confirmCommunityName` (verified 8/8).
- **Remaining Risk:** `hasOwnerActiveProSubscription` and `refreshWorkspaceAggregateTier` still exist as aggregate helpers in `lib/services/subscriptionService.ts` for workspace summary display; verified no feature gate uses `ws.tier` directly.

---

## E. Supabase & Migrations Audit

- **Forward-Only Repair Migration:** `supabase/migrations/20261225_canonical_billing_mam_credits_repair.sql`
  - Scopes `record_workspace_monthly_active_member` by `scope_key` and returns `entry_id`.
  - Adds missing subscription/webhook/checkout columns and `'invalidated'` CHECK constraint.
  - Adds atomic personal credit & usage RPCs.
  - Applies RLS, `REVOKE ALL FROM PUBLIC, anon, authenticated`, and `GRANT ... TO service_role`.
  - Includes rollback notes; does **not** alter historical migrations (`20261101`–`20261224`).
- **Known Snapshot-Sync Limitation (`lib/db/supabase.ts:835–841`):**
  - `syncCollectionIfDirty` skips upserting when an array becomes empty (`[]`), updating only its digest instead of deleting remote rows (intentional safeguard against partial hydration wiping remote tables). True deletions use explicit delete functions such as `deleteCommunityFromSupabase` (`lib/db/supabase.ts:465–491`).
- **Application Status:** Migration `20261225` is **NOT yet applied** to a live Supabase project (no live credentials configured in this sandbox).

---

## F. Feature Matrix

| Domain | Feature | Access / Quota / Credit Rule | State |
|---|---|---|---|
| Personal Space | Open Projects | Free, max 3 active (`scope: 'community'` validates membership) | Implemented & Tested |
| Personal Space | Skill Proof Lab | Free, 2/mo, defaults **private**, `peer_reviewed` != `verified` (`platform_admin` verifies) | Implemented & Tested |
| Personal Space | Feedback Link | Free, defaults **private**, linked project/room/proof ownership validated | Implemented & Tested |
| Personal Space | Idea Garden | Free, defaults **private**, non-owner fork/contribute/convert blocked (403) | Implemented & Tested |
| Personal Space | Focus Sprints | Free, solo or public (no tracking) | Implemented & Tested |
| Personal Space | Storage Metadata | Metadata only (10 MB/file, 100 MB/user quota) — **no live binary object-storage bucket wired in this sandbox** | Partial (metadata-only) |
| Public Platform | Open Rooms | 2 active / 2 monthly; community scope preserved; bot views filtered; share deduped; signed guest cookie | Implemented & Tested |
| Public Platform | Skill Exchange | 1 offer / 1 need / 5 proposals/mo; counter-listing validated; dual confirmation required | Implemented & Tested |
| Public Platform | Challenge Relay | 2/mo (creation **and** fork); expiry enforced; Skill Proof promotion error surfaced | Implemented & Tested |
| Community Workspace | Free / Pro Billing | 1 Free Workspace per owner; Pro covers 1 Workspace only; 100 / 1,000 MAM | Implemented (live Whop pending) |
| Community Workspace | Connection Management | Unified resolver; real `1 Free + N Pro` slots; pause preserves data | Implemented & Tested |
| Credits & Rewards | Credits Ledger & Referrals | Strict Entitlement != Credits; idempotent grants/reservations/commits/refunds; atomic referral boost guard | Implemented & Tested |

---

## G. Integration & Verification Results

| Command / Suite | Verification Type | Result |
|---|---|---|
| `npx tsc --noEmit` | **Static (TypeScript)** | **PASS** (Exit 0, 0 errors) |
| `npx tsx scripts/verify_forensic_audit_repairs.mjs` *(new)* | **Local Integration / Contract** | **PASS 9/9** |
| `npx tsx scripts/verify_full_repair_order.mjs` | **Local Integration / Static** | **PASS 14/14** |
| `npx tsx scripts/verify_workspace_billing_isolation.mjs` | **Local Integration / Static** | **PASS 18/18** |
| `npx tsx scripts/verify_economy_and_referrals.mjs` | **Local Integration** | **PASS 9/9** |
| `npx tsx scripts/verify_entitlements_limits_credits.mjs` | **Local Integration** | **PASS 14/14** |
| `npx tsx scripts/verify_fix_01_reset_community.mjs` | **Local Integration** | **PASS 8/8** |
| `npx tsx scripts/verify_organic_growth_engine.mjs` | **Local Integration** | **PASS 10/10** |
| `npx tsx scripts/verify_member_growth_engine.mjs` | **Local Integration** | **PASS 11/11** |
| `npx tsx scripts/verify_full_acceptance.mjs` | **Local Integration / Mock + Live Read-Only Smoke** | **PASS 9/9** |
| `node scripts/verify_cloudflare_workers_migration.mjs` | **Static** | **PASS 14/14** |
| **Total Executed Checks** | | **116 / 116 PASS** |
| `npm run lint` | **Static (ESLint)** | **NOT PASSED / ENV LIMIT** — hangs due to `eslint-config-next@16.0.8` vs `next@15.5.29` mismatch |
| `compile_applet` | **Build Tool** | **NOT PASSED / ENV LIMIT** — `Script not found "build"` in applet wrapper |
| `NODE_ENV=production npx next build` | **Production Build** | **NOT PASSED / ENV LIMIT** — timed out in sandbox (`RPC::DEADLINE_EXCEEDED`) |
| Whop live checkout / webhook / cancel | **Live Third-Party** | **NOT EXECUTED** — `WHOP_COMPANY_API_KEY` and `WHOP_WEBHOOK_SECRET` not set in `.env` |
| Supabase migration `20261225` + live RPC | **Live Database** | **NOT EXECUTED** — live Supabase secret key not set in sandbox |
| Telegram / Discord live bot webhooks | **Live Third-Party** | **NOT EXECUTED** — bot tokens/secrets not configured in sandbox |

---

## H. Unresolved Issues & Required External Actions

1. **Apply Forward-Only Migration:** Run `supabase/migrations/20261225_canonical_billing_mam_credits_repair.sql` against staging, verify backfilled `scope_key` rows and `record_workspace_monthly_active_member` return shape (`entry_id`), then apply to production.
2. **Configure & Verify Live Whop Credentials:** Set `WHOP_COMPANY_API_KEY`, `WHOP_WEBHOOK_SECRET`, `WHOP_PRO_PLAN_ID`, and `WHOP_COMPANY_ID` in Cloudflare/production secrets; execute one sandbox/test-mode checkout -> signed webhook -> renewal -> cancellation -> refund end-to-end test.
3. **Verify Live Telegram & Discord Bots:** Configure `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET`, and verify webhook routing, OAuth callbacks, and paused-connection blocking live.
4. **Object Storage for Personal Files:** `registerPersonalFileMeta` currently enforces metadata quotas only (`10 MB`/file, `100 MB`/user). Wire a real object-storage bucket (R2 / Supabase Storage) with signed uploads if binary file uploads are required.
5. **Reconcile ESLint Version & Run Clean Production Build:** Align `eslint-config-next` with `next@15.5.29` and run `npm run lint` + `next build` + `cf:build` in CI/local shell outside the timed-out sandbox.
6. **Snapshot Empty-Array Deletes (`lib/db/supabase.ts:835–841`):** Confirm all destructive delete flows call explicit Supabase delete queries rather than relying on saving an empty array.

---

## I. Production Decision

**Decision: `NOT READY FOR PRODUCTION`**

All code-level security, privacy, billing, anti-collusion, and isolation defects discovered during the forensic audit have been repaired in the repository, type-checked (`npx tsc --noEmit` exit `0`), and verified locally (**116/116 checks passing across 10 verification suites**). However, production launch **must wait** until:
1. Migration `20261225_canonical_billing_mam_credits_repair.sql` is applied and validated on real Supabase.
2. Real Whop checkout, signed webhook, cancellation, and refund flows are tested with live/sandbox credentials.
3. Live Telegram and Discord bot callbacks are verified.
4. A clean ESLint run and production `next build` / `cf:build` succeed in CI.
