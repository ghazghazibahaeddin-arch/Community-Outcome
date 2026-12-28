# FILE_COVERAGE.md — Stage 1 Measured Coverage Report

Generated strictly from `engineering-audit/FILE_INVENTORY.csv` and `engineering-audit/evidence/inventory_stats.json`. Excludes `node_modules`, `.next`, `.next-prod`, `.next-test`, `.open-next`, `.wrangler`, `.aistudio`, `.git`, and `engineering-audit`.

## 1. Exact Repository Counts
| Metric | Measured Count |
| --- | ---: |
| Total files inventoried | **244** |
| Text files (non-binary, non-generated/lock) | **224** |
| Source files (`.ts`/`.tsx`/`.js`/`.mjs`/`.css`, excl. `scripts/`) | **156** |
| Config files (incl. `.env.example`, `.gitignore`, JSON/config) | **11** |
| SQL migration files (`supabase/migrations/*.sql`) | **11** |
| Automated verification scripts (`scripts/verify_*.mjs`) | **20** |
| Binary assets (images, PDF, icons) | **14** |
| Generated / lock / type-declaration files | **6** |
| Total text lines across inventoried files | **154,634** |
| Lines reviewed in full (`REVIEWED_LINE_BY_LINE` + `CONFIG_REVIEWED` + `TEST_REVIEWED`) | **2,170** |

## 2. Classification Breakdown (`review_status`)
| Status | Count | Notes |
| --- | ---: | --- |
| `REVIEWED_LINE_BY_LINE` | **5** | Opened and inspected in full (100% of lines) |
| `REVIEWED_STRUCTURALLY` | **11** | Targeted deep inspection of high-risk blocks/handlers (files range from 184 to 8,963 lines) |
| `CONFIG_REVIEWED` | **8** | Full inspection of `package.json`, `eslint.config.mjs`, `.eslintrc.json`, `next.config.ts`, `tsconfig.json`, `wrangler.jsonc`, `open-next.config.ts`, `.env.example` |
| `TEST_REVIEWED` | **1** | `scripts/verify_protocol_audit_repairs.mjs` (created & inspected in full) |
| `GENERATED_OR_VENDOR` | **41** | Lockfiles, generated `.d.ts`, `data/` local JSON store, and 33 user-uploaded attachments under `public/assets/aistudio/` |
| `NOT_REVIEWED` | **178** | Remaining UI components, secondary API routes, older SQL migrations (`20261101`–`20261224`), CLI scripts, and older docs — **explicitly NOT claimed as line-by-line reviewed** |

## 3. Files Reviewed Line-by-Line (5)
1. `app/api/webhooks/whop/route.ts` (81 lines)
2. `app/api/auth/telegram/entry/route.ts` (261 lines — patched `F-NEW-02`)
3. `app/api/discord/callback/route.ts` (705 lines — patched `F-NEW-06`)
4. `supabase/migrations/20261225_canonical_billing_mam_credits_repair.sql` (609 lines)
5. `supabase/migrations/20261226_multi_scope_subscriptions_sync.sql` (94 lines)

Additional files opened in full during Pass 2 repair: `app/api/auth/forgot-password/route.ts` (42 lines — patched `F-NEW-12`).

## 4. Files Reviewed Structurally (11)
1. `app/api/data/route.ts` (5,316 lines — audited `delete_account`, `link_platform`, `unlink_platform`, `send_bot_test_message`, `.catch(() => {})` sites)
2. `app/api/telegram/poll/route.ts` (184 lines — audited `GET`/`POST` auth & RBAC)
3. `app/api/telegram/miniapp-agent/route.ts` (audited lines 1–55 & 225–250)
4. `app/api/discord/interactions/route.ts` (5,075 lines — audited Ed25519 signature verification & pause guard call sites)
5. `app/api/v1/community/route.ts` (audited lines 60–85 `persistDatabaseNow` handling)
6. `lib/db/supabase.ts` (3,260 lines — audited `subscriptions`, `billing_workspaces`, `pending_checkouts`, `scheduled_posts`, `payment_webhook_events`, `record_workspace_monthly_active_member` RPC calls)
7. `lib/services/subscriptionService.ts` (2,465 lines — audited `createWhopCheckoutSession` & pause enforcement)
8. `lib/services/botDomainService.ts` (2,800 lines — audited `sendOwnerBotTestMessage` lines 2680–2800)
9. `lib/services/auth.ts` (audited password hashing, session token hashing, cookie flags, `deleteUserAccount` line 840–865)
10. `lib/db/store.ts` (8,963 lines — audited `.catch(() => {})` handlers & pause enforcement call sites)
11. `components/PricingPlansSection.tsx` (1,820 lines — audited pricing state, historical currency/amount formatting, `create_checkout`, error/abort handling)

## 5. Honest Coverage Gaps & Rationale
- **Monolith file sizes** (`lib/db/store.ts` 8,963 lines, `lib/services/telegramBotProcessor.ts` 7,393 lines, `app/api/data/route.ts` 5,316 lines, `app/api/discord/interactions/route.ts` 5,075 lines) make full single-session manual line-by-line review impractical; targeted risk-based structural review + static scan + 12 automated suites were used instead.
- **178 files remain `NOT_REVIEWED`** in this protocol window (including `20261101`–`20261224` SQL migrations, secondary UI components, and 8 non-executed `scripts/verify_*.mjs` files). They are listed individually in `FILE_INVENTORY.csv`.
- **14 binary assets** were not inspected visually pixel-by-pixel.
