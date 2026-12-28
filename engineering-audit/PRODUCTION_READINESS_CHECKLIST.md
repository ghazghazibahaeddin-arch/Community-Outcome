# PRODUCTION_READINESS_CHECKLIST.md — Stage 11

## Code & Security Readiness
- [x] `npx tsc --noEmit` exits `0` (`evidence/tsc_post_repair.txt`)
- [x] Targeted `npx eslint` on all 5 modified route files exits `0` (`evidence/eslint_modified_routes.txt`)
- [x] All 12 automated regression/hardening suites pass (`148/148`, `evidence/all_verification_suites_tsx.txt`)
- [x] Zero hardcoded secrets, XSS (`dangerouslySetInnerHTML`/`innerHTML`), `eval`, or `window.alert` found in static scan
- [x] Direct unverified `link_platform` closed (`403`)
- [x] `GET /api/telegram/poll` gated behind owner/admin auth (`401`/`403`)
- [x] Unchecked `persistDatabaseNow` paths closed in Telegram entry, checkout, `delete_account`, `discord/callback`, `discord/connect`, `forgot-password`
- [x] Legacy `.eslintrc.json` removed (only `eslint.config.mjs` remains)
- [ ] Full `npm run lint` (`eslint .`) passes cleanly in CI (`BLOCKED` in sandbox — fix `eslint-config-next@16` vs `next@15` mismatch `F-NEW-10b` and re-enable `eslint.ignoreDuringBuilds: false` `F-NEW-10c`)
- [ ] Full `NODE_ENV=production next build` + `opennextjs-cloudflare build --skipNextBuild` passes in CI (`BLOCKED` in sandbox — `F-NEW-18`)
- [ ] Standardize lockfiles (`package-lock.json` vs `bun.lock`, `F-NEW-10d`)
- [ ] Close relational sync gap for `billing_workspaces` grace bounds & `scheduled_posts` lease fields (`F-NEW-09`)
- [ ] Gate/remove uncorrelatable `GET /api/billing/subscription` direct `checkoutUrl` (`F-NEW-13`)
- [ ] Resolve fire-and-forget `.catch(() => {})` on remote deletes (`F-NEW-15`)

## Database & Migrations (External — Staging First!)
- [ ] Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
- [ ] Run pre-migration duplicate check for `(community_id, scope_key)` on `public.subscriptions` (`F-NEW-14`)
- [ ] Apply migrations `20261101` through `20261226` on staging & verify RLS with `anon` key
- [ ] Run concurrency tests against live Postgres RPCs (`record_workspace_monthly_active_member`, credit reserve/commit/refund)
- [ ] Configure automated Supabase backups & test restore procedure

## External Integrations & Secrets (Cloudflare Workers / Prod)
- [ ] Set `APP_URL`, `NEXT_PUBLIC_APP_URL`, `WEBHOOK_ENCRYPTION_KEY`, `CRON_SECRET`
- [ ] Configure `WHOP_API_KEY`, `WHOP_COMPANY_API_KEY`, `WHOP_COMPANY_ID`, `WHOP_WEBHOOK_SECRET` and verify live Whop Sandbox checkout/renewal/cancel/refund
- [ ] Configure `DISCORD_CLIENT_SECRET` & verify live Discord OAuth + guild installation + slash commands
- [ ] Configure `TELEGRAM_OIDC_CLIENT_ID`, `TELEGRAM_OIDC_CLIENT_SECRET` & verify live Telegram OIDC + group entry ticket
- [ ] Configure `RESEND_API_KEY` & `EMAIL_FROM` (or explicitly disable email reset in UI copy)
- [ ] Configure `SUPABASE_STORAGE_BUCKET` (currently returns explicit `503 storage_not_configured` — link-based evidence still works)
- [ ] Register live webhooks (`/api/webhooks/whop`, `/api/telegram/webhook`, Discord Interactions endpoint) and external cron calling `/api/cron/process-scheduled` with `CRON_SECRET`

## Operational Governance
- [ ] Connect/commit workspace to Git / GitHub (`NO .git directory` exists in sandbox — `F-NEW-17`)
- [ ] Run headless browser QA pass (desktop `1280x800` + mobile `390x844`, RTL + LTR) across Owner, Member, Connection Center, Pricing, and Mini App
- [ ] Enable error monitoring & alerting on `503` health/persistence failures and `422`/`502` webhook/cancel failures
- [ ] Verify `GET /api/health?probe=ready` returns `HTTP 200` with `supabaseConnected: true` and `supabaseSchemaReady: true` in production
