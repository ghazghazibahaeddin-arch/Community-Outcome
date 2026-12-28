# ARCHITECTURE_AND_DEPENDENCY_MAP.md — Stage 2A

## 1. High-Level Architecture
Community Outcome is a **Next.js 15 App Router** full-stack platform designed for deployment on **Cloudflare Workers** via `@opennextjs/cloudflare` (and runnable on Node.js locally/standalone), backed by **Supabase PostgreSQL** (with an in-memory + local JSON fallback in development/test only), **Whop** billing/webhooks, **Discord** (OAuth + Ed25519 Interactions + REST bot), **Telegram** (Bot Webhook + Mini App + OIDC), and optional **Resend** transactional email.

```
[Web UI (app/*, components/*)]     [Telegram Mini App (/miniapp)]
[Discord Interactions / OAuth]     [Telegram Bot Webhook / Entry]
[Whop Webhooks]                    [Public API v1 / Cron]
              │
              ▼
   [Next.js Route Handlers: app/api/**]
     - Auth: lib/services/auth.ts (scrypt + SHA-256 hashed HttpOnly sessions)
     - CSRF / Signed Cookies: lib/services/securityConfig.ts
     - Validation / RateLimit: lib/services/validation.ts, rateLimit.ts
     - Env Binding Accessor: lib/env.ts (Cloudflare Workers + process.env)
              │
              ▼
   [Domain Services: lib/services/*]
     - subscriptionService.ts (multi-scope billing, MAM, Whop checkout/cancel)
     - paymentService.ts (Whop Standard Webhooks HMAC, idempotency, refunds)
     - personalEconomyService.ts (personal boost, credits ledger, referrals)
     - botDomainService.ts (TG/DC shared domain actions & readiness tests)
     - telegramBotProcessor.ts (7,393 lines — TG update/command router)
     - growthEngineService.ts (2,586 lines — rooms/projects/proofs/ideas)
     - experienceService.ts (2,309 lines — check-ins/quests/badges)
     - outboundWebhooks.ts (SSRF-guarded HMAC outbound dispatch)
              │
              ▼
   [Persistence Layer: lib/db/*]
     - store.ts (8,963 lines, 78 dependents — central in-memory DB facade)
     - supabase.ts (3,260 lines — two-way hydration, dirty-collection upsert, RPCs)
              │
              ▼
   [Supabase PostgreSQL (supabase/migrations/20261101..20261226)]
```

## 2. Largest Modules & Architectural Coupling
| File | Lines | Direct Dependents | Structural Risk |
| --- | ---: | ---: | --- |
| `lib/db/store.ts` | 8,963 | 78 | Extreme god-module; mixes CRUD, scheduling, bot state, and sync hooks |
| `lib/services/telegramBotProcessor.ts` | 7,393 | 7 | Large monolithic bot state machine |
| `app/api/data/route.ts` | 5,316 | 0 | Giant action-dispatch endpoint handling dozens of unrelated mutations |
| `app/api/discord/interactions/route.ts` | 5,075 | 0 | Large monolithic interaction/modal handler |
| `components/OwnerWorkspace.tsx` | 3,399 | 0 | Large stateful owner dashboard |
| `components/CommunityConnectionCenter.tsx` | 3,349 | 0 | Large TG/DC connection wizard |
| `lib/db/supabase.ts` | 3,260 | 7 | Complex dual snapshot (`app_state_kv`) + relational table sync |
| `components/MemberWorkspace.tsx` | 3,216 | 1 | Large stateful member workspace |

## 3. Dual Sources of Truth & Sync Risks Identified
1. **Relational Tables vs `app_state_kv` Snapshot (`lib/db/supabase.ts`):**
   - Hydration merges `full_db_snapshot_v1` with relational rows (`mergePreferNewer`).
   - `billing_workspaces` relational upsert omits `grace_period_start` / `grace_period_end` (`F-NEW-09`).
   - `scheduled_posts` relational upsert omits lease/retry columns (`scope_key`, `attempt_count`, `retry_at`, `lease_owner`, `lease_expires_at`, `channel_results`) (`F-NEW-09`).
   - `subscriptions` uses `onConflict: 'id'` while migration `20261226` creates an expression unique index on `(community_id, COALESCE(scope_key, 'community:' || community_id))` — if two different `id`s ever target the same `(community_id, scope_key)`, Postgres raises `23505`.
2. **Legacy vs Active Config Files:**
   - Removed redundant `.eslintrc.json` (`F-NEW-10a`).
   - Both `package-lock.json` and `bun.lock` remain (`F-NEW-10d`).
   - `eslint-config-next@16.0.8` vs `next@^15.5.29` mismatch (`F-NEW-10b`).
3. **Auth Identity Surface:**
   - Verified OAuth/OIDC (`discord/callback`, `auth/telegram/callback`, `auth/telegram/miniapp`) coexisted with unverified legacy `case 'link_platform'` in `app/api/data/route.ts` — closed in Stage 8 (`F-NEW-01`).
4. **Pause Enforcement Coverage:**
   - `isExternalConnectionPausedForCommunity` is enforced in `app/api/discord/interactions/route.ts`, `lib/services/telegramBotProcessor.ts`, and `lib/db/store.ts` announcement dispatch — NOT enforced in `app/api/discord/callback/route.ts` or `app/api/auth/telegram/entry/route.ts` membership sync (logged as logical gap for review).
5. **Security & Isolation Positives Verified:**
   - `crypto.scryptSync` + 16-byte salt + `timingSafeEqual` for passwords; SHA-256 hashed 32-byte session tokens; HttpOnly/SameSite/Secure cookie flags.
   - Ed25519 Discord signature verification via `discord-interactions` with Web Crypto fallback.
   - Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `window.alert`, or hardcoded secrets in source.
   - RLS enabled across all core billing/credit tables; `SECURITY DEFINER` RPCs revoked from `PUBLIC`/`anon`/`authenticated` and granted strictly to `service_role`.
