# FINAL_RELEASE_DECISION.md

## Final Decision

**`NOT READY FOR CUSTOMER USE`**

*(Honest evidence-based classification per Stage 12 protocol rules. Do NOT launch to paying customers until all blockers below are resolved and verified on staging.)*

## Why This Decision Was Chosen
1. **Live database & migrations unverified (`F-NEW-16`, `BLOCKED`):** No Supabase credentials are configured in this environment (`supabaseConfigured: false`, `persistenceMode: "local_memory"`). Migrations `20261101`–`20261227` have **not** been applied to or tested on a real PostgreSQL instance, and RLS/concurrency RPCs have not been executed live.
2. **External payment, OAuth & email integrations unverified live (`F-NEW-16`, `BLOCKED`):** Whop (`whopWebhookSecretConfigured: false`, no API key), Discord OAuth (`discordOAuthSecretConfigured: false`), Telegram OIDC (`telegramOidcCodeFlowConfigured: false`), Resend email (`emailProviderConfigured: false`), and Supabase Storage are all unconfigured in this sandbox.
3. **Full production build & full repository lint blocked in container (`F-NEW-18`, `BLOCKED`):** `npm run lint` (`eslint .`) and `NODE_ENV=production next build` timed out (`RPC::DEADLINE_EXCEEDED`), and `next.config.ts` currently sets `eslint.ignoreDuringBuilds: true`.
4. **Incomplete line-by-line & browser coverage:** `178` of `244` inventoried files are classified `NOT_REVIEWED` line-by-line (primarily older migrations, secondary UI components, and 8 non-executed test scripts), and full multi-role headless browser QA on `OwnerWorkspace`, `MemberWorkspace`, `CommunityConnectionCenter`, and `/miniapp` remains pending.
5. **No local Git history (`F-NEW-17`):** No `.git` directory is present in `/app/applet`.

## What IS Proven Healthy Today (Evidence-Backed)
- **TypeScript:** `npx tsc --noEmit` exits `0` (`evidence/tsc_post_repair.txt`).
- **Targeted ESLint:** All 5 Round 1 modified route files (`evidence/eslint_modified_routes.txt`) and all 6 Round 2 modified route files (`evidence/eslint_round2_routes.txt`) pass with `0` errors / `0` warnings.
- **Automated Regression Suites:** **13/13 suites pass — 165/165 assertions PASSED, 0 FAILED** (`evidence/all_verification_suites_tsx.txt`), including runtime route/store verification in `scripts/verify_deep_round2_repairs.mjs` (`17/17 PASSED`).
- **19 Total Code/Config/Migration Repairs Confirmed On Disk (`REPAIR_LOG.md`):**
  - Round 1 (`12`): unverified `link_platform` closed (`403`), `GET /api/telegram/poll` authenticated (`401`/`403`), unchecked `persistDatabaseNow` paths closed in 6 files, `amountUsd: null` -> `0` bug fixed, Pricing UI `'USD'`/live-price history fallback removed, Discord callback substring matching removed, redundant `.eslintrc.json` deleted.
  - Round 2 (`7`): `update_member_role` / `updateCommunityMemberRole` privilege escalation closed (`platform_admin` blocked unconditionally, `community_owner` restricted to `platform_admin`, strict role allowlist & user check), forward migration `20261227_scope_keys_grace_and_scheduled_lease.sql` + symmetric `lib/db/supabase.ts` sync/hydration (`scope_key` on API keys & webhooks, grace/payment columns on `billing_workspaces`, lease/retry columns on `scheduled_posts`), public `GET /api/referrals?code=` stripped of private user IDs + checked persist, all 5 Supabase delete helpers now inspect PostgREST `{ error }` + remote-first awaited GDPR `delete_account`/`unlink_platform`, `telegram/miniapp` auth fail-closed before cookie emission, `GET /api/billing/subscription` `checkoutUrl` gated behind `WHOP_ALLOW_DIRECT_CHECKOUT`, and `telegram/chat-picker DELETE`, `telegram/poll POST`, and `telegram/miniapp-agent` persistence hardened.
- **Static Security Scan:** Zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, zero hardcoded secrets, zero `window.alert`/`confirm`/`prompt`, zero `TODO`/`FIXME` (`evidence/static_security_scan.txt`).

## Exact Next Steps to Reach `READY FOR CUSTOMER USE`
1. Sync repository into Git/GitHub (`F-NEW-17`) and align `eslint-config-next` with Next.js `15.x` + single lockfile (`F-NEW-10b/d`).
2. Run full `npm run lint`, `NODE_ENV=production next build`, and `opennextjs-cloudflare build --skipNextBuild` in CI (`F-NEW-18`).
3. Provision **staging** Supabase, Whop Sandbox, Discord OAuth, Telegram OIDC, Resend, `WEBHOOK_ENCRYPTION_KEY`, and `CRON_SECRET`; run duplicate-row diagnostic query (`F-NEW-14`), apply migrations `20261101`–`20261227`, and verify `GET /api/health?probe=ready` returns `supabaseSchemaReady: true`.
4. Execute live staging E2E & headless browser QA across all 8 customer roles before promoting to production.
