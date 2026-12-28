# TEST_EVIDENCE.md — Stage 9 Executed Test Proof

All raw outputs referenced below are stored in `engineering-audit/evidence/`.

## 1. Static Checks
| Test ID | Command | Environment | Expected | Actual | Status | Artifact | Related Findings |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ST-01 | `npx tsc --noEmit` (baseline) | Node v22.24.0 / TS 5.9.3 | EXIT 0 | `TSC_BASELINE_EXIT=0` | **PASS** | `evidence/tsc_baseline.txt` | Baseline |
| ST-02 | `npx tsc --noEmit` (post-repair Round 2) | Node v22.24.0 / TS 5.9.3 | EXIT 0 | `EXIT=0` | **PASS** | `evidence/tsc_post_repair.txt` | `F-NEW-01..12,13,15,19..22` |
| ST-03 | `npx eslint` on 5 Round 1 modified route files (`telegram/entry`, `forgot-password`, `discord/callback`, `discord/connect`, `telegram/poll`) | ESLint 9.39.1 (`eslint.config.mjs`) | EXIT 0 | `ESLINT_MOD_ROUTES_EXIT=0` (0 errors, 0 warnings) | **PASS** | `evidence/eslint_modified_routes.txt` | `F-NEW-02,05,06,10a,11,12` |
| ST-03b | `npx eslint` on 6 Round 2 modified route files (`telegram/miniapp`, `billing/subscription`, `referrals`, `telegram/chat-picker`, `telegram/miniapp-agent`, `telegram/poll`) | ESLint 9.39.1 (`eslint.config.mjs`) | EXIT 0 | `EXIT=0` (0 errors, 0 warnings) | **PASS** | `evidence/eslint_round2_routes.txt` | `F-NEW-13,19,20,21` |
| ST-04 | `npm run lint` (`eslint .`) | Container | EXIT 0 | Timed out (`RPC::DEADLINE_EXCEEDED`) | **BLOCKED** | Sandbox timeout | `F-NEW-10b, F-NEW-18` |
| ST-05 | `NODE_ENV=production next build` | Container | EXIT 0 | Timed out (`RPC::DEADLINE_EXCEEDED`) | **BLOCKED** | Sandbox timeout | `F-NEW-18` |
| ST-06 | Static security grep scan | Repo source | No XSS/eval/hardcoded secrets/alerts | 0 XSS/eval, 0 hardcoded secrets, 0 TODO/FIXME, 0 `window.alert` | **PASS** | `evidence/static_security_scan.txt` | Pass 1 |

## 2. Automated Verification Suites (`npx tsx` — `evidence/all_verification_suites_tsx.txt`)
| Test ID | Script | Exit | Measured Result | Status | Related Findings |
| --- | --- | ---: | --- | --- | --- |
| AT-00 | `scripts/verify_deep_round2_repairs.mjs` | 0 | **17/17 PASSED (0 FAILED)** (runtime + static!) | **PASS** | `F-NEW-09,13,15,19..22` |
| AT-01 | `scripts/verify_protocol_audit_repairs.mjs` | 0 | **12/12 PASSED (0 FAILED)** | **PASS** | `F-NEW-01..12` |
| AT-02 | `scripts/verify_master_hardening.mjs` | 0 | **12/12 PASSED** | **PASS** | `F-PREV-01` |
| AT-03 | `scripts/verify_forensic_audit_repairs.mjs` | 0 | **17/17 PASSED** | **PASS** | `F-PREV-01` |
| AT-04 | `scripts/verify_full_repair_order.mjs` | 0 | **14/14 PASSED** | **PASS** | `F-PREV-01` |
| AT-05 | `scripts/verify_workspace_billing_isolation.mjs` | 0 | **18/18 PASSED** | **PASS** | `F-PREV-01` |
| AT-06 | `scripts/verify_economy_and_referrals.mjs` | 0 | **9/9 PASSED** | **PASS** | `F-PREV-01` |
| AT-07 | `scripts/verify_entitlements_limits_credits.mjs` | 0 | **14/14 PASSED** | **PASS** | `F-PREV-01` |
| AT-08 | `scripts/verify_fix_01_reset_community.mjs` | 0 | **8/8 PASSED** | **PASS** | `F-PREV-01` |
| AT-09 | `scripts/verify_organic_growth_engine.mjs` | 0 | **10/10 PASSED** | **PASS** | `F-PREV-01` |
| AT-10 | `scripts/verify_member_growth_engine.mjs` | 0 | **11/11 PASSED** | **PASS** | `F-PREV-01` |
| AT-11 | `scripts/verify_full_acceptance.mjs` | 0 | **9/9 PASSED** (incl. read-only live HTTP smoke checks!) | **PASS** | `F-PREV-01` |
| AT-12 | `scripts/verify_cloudflare_workers_migration.mjs` | 0 | **14/14 PASSED** | **PASS** | Cloud/Edge config |
| **Total** | **13 suites executed** | **0** | **165 / 165 PASSED (0 FAILED)** | **PASS** | |

> Note: Running 10 of these scripts with plain `node` fails with `ERR_MODULE_NOT_FOUND` because they import `.ts` modules; they are verified via `npx tsx`.

## 3. Live HTTP & External Integration Checks
| Test ID | Target | Result | Status | Artifact / Note |
| --- | --- | --- | --- | --- |
| LH-01 | `GET /api/health?probe=live` | `HTTP 200` (`status: "alive"`) | **PASS** | `evidence/baseline.txt` + post-repair check |
| LH-02 | `GET /api/health?probe=ready` (dev) | `HTTP 200` (`persistenceMode: "local_memory"`, `supabaseConfigured: false`) | **PASS (DEV ONLY)** | `evidence/baseline.txt` |
| LH-03 | `verify_full_acceptance.mjs` embedded live smoke checks | `/health=200`, `/=200`, `/miniapp=200`, `/auth/login=200`, `/billing unauth=401`, `/discord bad sig=401`, `/tg bad secret=403`, `/api/data unauth=empty` | **PASS** | `evidence/all_verification_suites_tsx.txt` |
| LH-04 | Full multi-route `curl` loop (incl. `/discover`, `/api/growth`, `/api/data`) | Timed out (`RPC::DEADLINE_EXCEEDED`) compiling large cold dev routes simultaneously | **BLOCKED** | Sandbox compile constraint |
| EX-01 | Live Supabase PostgreSQL migrations (`20261225`, `20261226`), RLS & RPC concurrency | Not executed (`supabaseConfigured: false`) | **BLOCKED** | Requires staging Supabase credentials |
| EX-02 | Live Whop checkout, renewal, refund, dispute webhooks | Not executed (`whopWebhookSecretConfigured: false`, no API key) | **BLOCKED** | Requires Whop sandbox credentials |
| EX-03 | Live Discord OAuth & Telegram OIDC code flows | Not executed (OAuth client secrets absent) | **BLOCKED** | Requires OAuth client secrets |
| EX-04 | Live Resend transactional email delivery | Not executed (`emailProviderConfigured: false`) | **BLOCKED** | Requires `RESEND_API_KEY` |

## 4. Verification Scripts Present But Not Re-Run In This Protocol (8)
`verify_all_journeys.mjs`, `verify_billing_and_workspace_e2e.mjs`, `verify_bot_repairs.mjs`, `verify_discovery_linking.mjs`, `verify_full_audit.mjs`, `verify_identity_membership_routing.mjs`, `verify_production_security.mjs`, `verify_remediation_e2e.mjs` (individually listed in `FILE_INVENTORY.csv` as `NOT_RUN_THIS_PROTOCOL`).
