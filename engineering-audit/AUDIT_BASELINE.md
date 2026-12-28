# AUDIT_BASELINE.md — Stage 0 Baseline Snapshot

Captured: `2026-12-27T02:53Z–03:52Z` (verified directly from `engineering-audit/evidence/baseline.txt` and `engineering-audit/evidence/tsc_baseline.txt`).

## 1. Repository & Version Control
- Workspace root: `/app/applet`
- Package name / version: `community-outcome` (`0.1.0`, `private: true`)
- **Git status:** **NO `.git` directory** exists in `/app/applet`. Local branch creation, commit diffs, and git history tracking are unavailable in this sandbox (`BLOCKED`).

## 2. Runtime & Tooling Versions
- Node.js: `v22.24.0`
- npm: `10.9.9`
- Bun: `1.4.5`
- Next.js: `^15.5.29`
- React / React DOM: `19.2.1`
- TypeScript: `5.9.3` (`strict: true`, `noEmit: true`)
- ESLint: `9.39.1`
- `eslint-config-next`: `16.0.8` (**Version mismatch** vs `next@^15.5.29` — tracked as `F-NEW-10b`)
- `@supabase/supabase-js`: `^2.118.0`
- `@whop/sdk`: `^2.8.1`
- `@opennextjs/cloudflare`: `^1.19.11`
- `wrangler`: `^4.161.0`
- `discord-interactions`: `^4.4.0`

## 3. Lockfiles & Configuration Files Present
- Dual lockfiles detected: `package-lock.json` (`395,268` bytes) AND `bun.lock` (`193,517` bytes) — tracked as `F-NEW-10d`.
- Duplicate ESLint configs at baseline: `eslint.config.mjs` (flat) AND `.eslintrc.json` (legacy) — `.eslintrc.json` removed during Stage 8 (`F-NEW-10a`).
- `next.config.ts`: `eslint.ignoreDuringBuilds: true` (`F-NEW-10c`), `typescript.ignoreBuildErrors: false`, `output: 'standalone'`, `images.unoptimized: true`.
- `open-next.config.ts`, `wrangler.jsonc`, `tsconfig.json`, `postcss.config.mjs`.

## 4. Environment Configuration (Names Only — Zero Secret Values Printed)
- `.env` / `.env.local`: **None present on disk.** Only `.env.example` (`71` lines) exists.
- Shell env vars matching service patterns: `APP_URL`, `NEXT_TELEMETRY_DISABLED`, `NODE_ENV` (all service credentials unset in shell).
- Runtime readiness probe (`GET /api/health?probe=ready` in development mode):
  - `persistenceMode`: `local_memory`
  - `supabaseConfigured`: `false` (`supabaseConnected: false`, `supabaseSchemaReady: false`)
  - `integrations.discordConfigured`: `true`, `discordBotTokenConfigured`: `true`, `discordOAuthSecretConfigured`: `false`
  - `integrations.telegramBotConfigured`: `true`, `telegramWebhookSecretConfigured`: `true`, `telegramOidcConfigured`: `true`, `telegramOidcCodeFlowConfigured`: `false`
  - `integrations.whopWebhookSecretConfigured`: `false`
  - `integrations.emailProviderConfigured`: `false`

## 5. Package Scripts (`package.json`)
- `dev`: `next dev -p 3000`
- `build`: `NODE_ENV=production next build && opennextjs-cloudflare build --skipNextBuild`
- `start`: `next start -p 3000`
- `lint`: `eslint .`
- `cf:build` / `cf:preview` / `cf:deploy` / `cf:typegen`
- `telegram:register`, `repair:check`, `secrets:rotate`

## 6. Database Migrations Present (11 SQL files)
1. `20261101_init_schema.sql`
2. `20261120_production_authoritative_rls.sql`
3. `20261128_bot_states_and_logs.sql`
4. `20261129_member_identity_discovery_routing.sql`
5. `20261201_telegram_widget_hashed_sessions.sql`
6. `20261203_billing_workspaces_mam_whop.sql`
7. `20261208_fix_service_role_table_grants.sql`
8. `20261216_community_experience.sql`
9. `20261224_consolidated_growth_and_workspace_billing.sql`
10. `20261225_canonical_billing_mam_credits_repair.sql`
11. `20261226_multi_scope_subscriptions_sync.sql`

> **External DB Status:** Not applied to any live Supabase instance from this sandbox (no credentials available).

## 7. Baseline Static Checks & Known Sandbox Constraints
- `npx tsc --noEmit`: `EXIT=0` (`engineering-audit/evidence/tsc_baseline.txt`).
- `GET /api/health?probe=live`: `HTTP 200` (`status: "alive"`).
- `GET /api/health?probe=ready`: `HTTP 200` in development (`persistenceMode: "local_memory"`).
- Static security scan (`engineering-audit/evidence/static_security_scan.txt`): 0 `dangerouslySetInnerHTML`/`innerHTML`/`eval`, 0 hardcoded secret patterns, 0 `TODO`/`FIXME`/`HACK`, 0 `window.alert`/`confirm`/`prompt`; empty `.catch(() => {})` calls logged and audited.
- `npm run lint` (`eslint .`) and `NODE_ENV=production next build` previously hung / hit `RPC::DEADLINE_EXCEEDED` in this container. Targeted `npx eslint <small-file-list>` works cleanly.
- Running large sequential curl loops hitting cold Next.js dev routes concurrently triggers container compilation timeouts; live endpoint verification relies on `verify_full_acceptance.mjs` + targeted bounded checks.
