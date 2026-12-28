// Community Outcome — Master Audit Protocol Stage 8 Regression Verification
// Proves every new bug found and repaired during the independent engineering audit stays fixed.
import fs from 'node:fs';
import path from 'node:path';

let passed = 0;
let failed = 0;

function assert(cond, name, detail = '') {
  if (cond) {
    console.log(`  PASS  ${name}`);
    passed++;
  } else {
    console.error(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
    failed++;
  }
}

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

console.log('=== PROTOCOL AUDIT REPAIRS VERIFICATION ===');

// 1. Direct unverified link_platform disabled in app/api/data/route.ts
const dataRoute = read('app/api/data/route.ts');
const linkPlatformBlock = dataRoute.slice(
  dataRoute.indexOf("case 'link_platform':"),
  dataRoute.indexOf("case 'unlink_platform':")
);
assert(
  linkPlatformBlock.includes('status: 403') &&
    !linkPlatformBlock.includes('dbOperations.linkPlatformIdentity'),
  'F-NEW-01: direct unverified link_platform returns 403 and does not call linkPlatformIdentity'
);

// 2. delete_account checks persistDatabaseNow result before clearing cookie
const delBlock = dataRoute.slice(
  dataRoute.indexOf("case 'delete_account':"),
  dataRoute.indexOf("case 'link_platform':")
);
assert(
  delBlock.includes('const persistRes = await persistDatabaseNow(env);') &&
    delBlock.includes('if (!persistRes.ok)') &&
    delBlock.includes('status: 503'),
  'F-NEW-07a: delete_account fails closed with 503 when persistDatabaseNow fails'
);

// 3. No swallowed persistDatabaseNow(.catch(() => {})) left in app/api/data/route.ts
assert(
  !dataRoute.includes('persistDatabaseNow(env).catch(() => {})'),
  'F-NEW-07b: redundant swallowed persistDatabaseNow(.catch(() => {})) removed from data route'
);

// 4. app/api/auth/telegram/entry/route.ts checks all persistDatabaseNow calls
const tgEntry = read('app/api/auth/telegram/entry/route.ts');
const entryPersistCalls = (tgEntry.match(/await persistDatabaseNow\(/g) || []).length;
const entryCheckedCalls = (tgEntry.match(/const persist[A-Za-z]+ = await persistDatabaseNow\(/g) || []).length;
assert(
  entryPersistCalls >= 4 && entryPersistCalls === entryCheckedCalls,
  'F-NEW-02: all persistDatabaseNow calls in telegram/entry fail closed on !ok',
  `total=${entryPersistCalls}, checked=${entryCheckedCalls}`
);

// 5. createWhopCheckoutSession checks persistDatabaseNow result and invalidates local row on failure
const subSvc = read('lib/services/subscriptionService.ts');
const checkoutFn = subSvc.slice(
  subSvc.indexOf('export async function createWhopCheckoutSession'),
  subSvc.indexOf('export function applySubscriptionUpdate')
);
assert(
  checkoutFn.includes('const persistRes = await persistDatabaseNow(env);') &&
    checkoutFn.includes('if (!persistRes.ok)') &&
    checkoutFn.includes("stored.status = 'invalidated'"),
  'F-NEW-03: createWhopCheckoutSession invalidates pending checkout and throws if DB sync fails'
);

// 6. lib/db/supabase.ts does not coerce null/empty amountUsd via Number.isFinite(Number(...))
const supaTs = read('lib/db/supabase.ts');
assert(
  !supaTs.includes('Number.isFinite(Number(e.amountUsd))') &&
    !supaTs.includes('Number.isFinite(Number(s.amountUsd))') &&
    supaTs.includes("amount_usd: typeof e.amountUsd === 'number' && Number.isFinite(e.amountUsd) ? e.amountUsd : null"),
  'F-NEW-04: supabase.ts preserves null for missing webhook amount_usd instead of coercing null -> 0'
);

// 7. GET /api/telegram/poll requires authenticated owner/admin session
const tgPoll = read('app/api/telegram/poll/route.ts');
const getBlock = tgPoll.slice(tgPoll.indexOf('export async function GET'), tgPoll.indexOf('export async function POST'));
assert(
  getBlock.includes('getAuthenticatedUserFromRequest') &&
    getBlock.includes('status: 401') &&
    getBlock.includes('status: 403'),
  'F-NEW-05: GET /api/telegram/poll requires authenticated owner or platform_admin'
);

// 8. app/api/discord/callback/route.ts strict storedStateObj.communityId & checked persistDatabaseNow
const dcCallback = read('app/api/discord/callback/route.ts');
assert(
  !dcCallback.includes('state.includes(`_${c.id}_`)') &&
    dcCallback.includes('const persistPendingRes = await persistDatabaseNow(env') &&
    dcCallback.includes('if (!persistPendingRes.ok)'),
  'F-NEW-06: Discord callback removes substring community match and checks pending guild persistence'
);

// 9. PricingPlansSection does not default missing historical currency to USD or show live price as historical amount
const pricingUi = read('components/PricingPlansSection.tsx');
assert(
  !pricingUi.includes("item.currency || 'USD'") &&
    !pricingUi.includes("effectiveWorkspace?.currency || 'USD'") &&
    !pricingUi.includes(": isPro\n                        ? livePricing.formattedPrice") &&
    pricingUi.includes('Historical amount not recorded'),
  'F-NEW-08: PricingPlansSection preserves unknown historical currency/amount instead of stamping USD or live price'
);

// 10. Legacy .eslintrc.json removed (only flat eslint.config.mjs remains)
assert(
  !fs.existsSync(path.join(process.cwd(), '.eslintrc.json')) &&
    fs.existsSync(path.join(process.cwd(), 'eslint.config.mjs')),
  'F-NEW-10a: redundant legacy .eslintrc.json removed; flat eslint.config.mjs kept'
);

// 11. app/api/discord/connect/route.ts checks persistDatabaseNow result
const dcConnect = read('app/api/discord/connect/route.ts');
assert(
  dcConnect.includes("const persistRes = await persistDatabaseNow(env, { scope: 'auth' });") &&
    dcConnect.includes('if (!persistRes.ok)') &&
    dcConnect.includes('status: 503'),
  'F-NEW-11: discord/connect fails closed with 503 if connection persistence fails'
);

// 12. app/api/auth/forgot-password/route.ts checks persistDatabaseNow result
const forgotPw = read('app/api/auth/forgot-password/route.ts');
assert(
  forgotPw.includes('const persistRes = await persistDatabaseNow(env);') &&
    forgotPw.includes('if (!persistRes.ok)') &&
    forgotPw.includes('status: 503'),
  'F-NEW-12: forgot-password fails closed with 503 if reset token persistence fails'
);

console.log(`\nRESULT: ${passed}/${passed + failed} PASSED (${failed} FAILED)`);
process.exit(failed > 0 ? 1 : 0);
