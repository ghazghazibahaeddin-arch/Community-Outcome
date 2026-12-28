# API_AND_INTEGRATION_REPORT.md — Stages 2–5

## 1. External Integration Status (Live Readiness Probe in Sandbox)
Source: `engineering-audit/evidence/baseline.txt` (`GET /api/health?probe=ready` in `development` mode).

| Integration | Sandbox Config Status | Verification Level | Notes |
| --- | --- | --- | --- |
| **Supabase PostgreSQL** | `supabaseConfigured: false` | `BLOCKED_EXTERNAL` | App runs in `local_memory` in dev; fails closed `503` in production health readiness |
| **Supabase Storage** | `SUPABASE_STORAGE_BUCKET` unset | `EXPLICITLY_DISABLED` | Direct uploads return `503 storage_not_configured` while external links remain functional |
| **Whop Billing & Webhooks** | `whopWebhookSecretConfigured: false`, `WHOP_API_KEY` unset | `MOCK/CONTRACT_ONLY` (`LIVE_BLOCKED`) | Webhook returns `503` without secret; live pricing returns `unavailable` without API key |
| **Discord Bot & Interactions** | `discordConfigured: true`, `discordBotTokenConfigured: true` | `LOCAL_SIG_VERIFIED` (`LIVE_DELIVERY_BLOCKED`) | Ed25519 verification checked; no live guild E2E executed |
| **Discord OAuth** | `discordOAuthSecretConfigured: false` | `BLOCKED_EXTERNAL` | Token exchange cannot run live without `DISCORD_CLIENT_SECRET` |
| **Telegram Bot & Webhook** | `telegramBotConfigured: true`, `telegramWebhookSecretConfigured: true` | `LOCAL_GUARD_VERIFIED` (`LIVE_DELIVERY_BLOCKED`) | Webhook rejects bad secret (`403`); `GET /api/telegram/poll` now requires owner/admin auth |
| **Telegram OIDC Code Flow** | `telegramOidcCodeFlowConfigured: false` | `BLOCKED_EXTERNAL` | OIDC token exchange requires `TELEGRAM_OIDC_CLIENT_SECRET` |
| **Transactional Email (Resend)** | `emailProviderConfigured: false` | `BLOCKED_EXTERNAL` | Password reset emails cannot be delivered live without `RESEND_API_KEY` |
| **Cron Scheduler** | `CRON_SECRET` unset in shell | `FAIL_CLOSED_VERIFIED` | `/api/cron/process-scheduled` returns `503` outside dev/test when unset |

## 2. API Security & Hardening Summary (Inspected Routes)
- `POST /api/webhooks/whop` (`REVIEWED_LINE_BY_LINE`): Hydrates DB before verifying raw body HMAC-SHA256 (`Standard Webhooks`), claims atomic dedupe lock, releases lock on `!processResult.success` or `!persistRes.ok` (`503`), returns `401`/`422`/`503` cleanly.
- `POST /api/discord/interactions` (`REVIEWED_STRUCTURALLY`): Ed25519 signature check via `verifyKey` + Web Crypto fallback; enforces `isExternalConnectionPausedForCommunity`.
- `GET /api/auth/telegram/entry` (`REVIEWED_LINE_BY_LINE`): Single-use ticket + matching Telegram identity + live `getChatMember` check + strict `scopeKey` MAM check; **fixed (`F-NEW-02`)** to check all 4 `persistDatabaseNow` results.
- `GET /api/discord/callback` (`REVIEWED_LINE_BY_LINE`): CSRF state cookie + manageable guild ownership check + bot presence/permission verification; **fixed (`F-NEW-06`)** to remove substring community match and check pending guild persistence.
- `POST /api/discord/connect` (`REVIEWED_STRUCTURALLY`): **fixed (`F-NEW-11`)** to return `503` when `persistDatabaseNow` fails.
- `GET /api/telegram/poll` (`REVIEWED_STRUCTURALLY`): **fixed (`F-NEW-05`)** to require authenticated owner/admin (`401`/`403`) before calling Telegram `getWebhookInfo`.
- `POST /api/auth/forgot-password` (`REVIEWED_LINE_BY_LINE`): Rate-limited 10/min; **fixed (`F-NEW-12`)** to return `503` if token persistence fails.
- `POST /api/data` (`REVIEWED_STRUCTURALLY`): **fixed (`F-NEW-01`)** direct unverified `link_platform` -> `403`; **fixed (`F-NEW-07a`)** `delete_account` checks `persistDatabaseNow` (`503`); **fixed (`F-NEW-07b`)** removed redundant swallowed `.catch(() => {})`.
- `GET/POST /api/billing/subscription` (`REVIEWED_STRUCTURALLY`): Strict owner/admin RBAC, strict `parseBillingScopeKeyStrict`, checked `persistDatabaseNow` on POST actions (`503` on failure), `502`/`409` on provider cancel errors; **open note `F-NEW-13`**: `GET` still emits legacy query-param `checkoutUrl` (UI properly calls `POST create_checkout`).
- `GET/POST /api/v1/community`: Scoped API keys, cross-scope `403`, `safeParseJsonBody`, checked `persistDatabaseNow` on POST.

## 3. ESLint Verification on API Routes
- `engineering-audit/evidence/eslint_modified_routes.txt`: `app/api/auth/telegram/entry/route.ts`, `app/api/auth/forgot-password/route.ts`, `app/api/discord/callback/route.ts`, `app/api/discord/connect/route.ts`, `app/api/telegram/poll/route.ts` -> **`ESLINT_MOD_ROUTES_EXIT=0` (0 errors, 0 warnings)**.
- `app/api/auth`, `billing`, `webhooks`, `v1`, `health`, `cron`, `referrals`, `support`, `economy`, `growth`, `member` and `app/api/discord`, `telegram`, `integrations`, `public`, `badge`, `impact` passed targeted ESLint (`EXIT=0`) in the prior pre-restart sweep.

## 4. Open Integration Gaps
- Live E2E delivery against Telegram Bot API, Discord API/OAuth, Whop Sandbox, Supabase Storage, and Resend remains **`BLOCKED_EXTERNAL`**.
- `app/api/discord/callback` and `app/api/auth/telegram/entry` do not currently consult `isExternalConnectionPausedForCommunity` during OAuth/entry membership sync (only bot interaction & announcement paths do).
