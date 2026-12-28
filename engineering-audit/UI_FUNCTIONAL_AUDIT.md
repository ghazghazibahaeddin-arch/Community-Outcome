# UI_FUNCTIONAL_AUDIT.md — Stage 4

## 1. Scope & Honest Method Disclosure
Due to sandbox container limits on compiling massive Next.js dev routes concurrently and the lack of live Supabase/Whop/OAuth credentials, this UI audit combines:
- **Targeted code inspection** of `components/PricingPlansSection.tsx` (key state transitions, error handling, historical pricing display, checkout/cancel buttons) and `app/page.tsx` / `components/PrivacyPoliciesSection.tsx` (prior repair).
- **Static DOM/security scan** (`engineering-audit/evidence/static_security_scan.txt`).
- **Contract verification** via `verify_workspace_billing_isolation.mjs` (`18/18`), `verify_full_acceptance.mjs` (`9/9` including 26/26 Action Link types & UI coverage), and `verify_protocol_audit_repairs.mjs` (`12/12`).
- **NOT performed in this session:** Automated headless Playwright click-through across every button/modal/mobile viewport of `OwnerWorkspace.tsx` (3,399 lines), `MemberWorkspace.tsx` (3,216 lines), `CommunityConnectionCenter.tsx` (3,349 lines), and `app/miniapp/page.tsx` (2,750 lines). Those screens are explicitly marked **`PARTIAL / NOT_FULLY_BROWSER_TESTED`**.

## 2. Pricing & Billing UI (`components/PricingPlansSection.tsx`)
### Verified Behaviors
- Uses `AbortController` when switching `activeScopeKey` to prevent stale scope responses overwriting the newly selected target.
- Distinguishes `loading`, `unavailable`, `one_time`, `past_due`, `pending_payment`, `cancellation_requested`, `cancellation_confirmed`, `provider_unavailable`, `plan_unavailable`.
- Disables checkout button when `isStartingCheckout || isLoadingScoped || !selectedTarget || !connectionReady || livePricing.pricingStatus === 'unavailable'`.
- Upgrade button calls `POST /api/billing/subscription` with `{ action: 'create_checkout' }` (never redirects directly to `GET.checkout.checkoutUrl`).
- Displays explicit stale-data error banner when billing refresh fails.

### Defect Found & Repaired (`F-NEW-08`)
- **Before:** Lines 999–1012 defaulted missing historical currency to `'USD'` and displayed `livePricing.formattedPrice` (the current advertised price) when a Pro subscription had no recorded historical paid amount. Lines 1586–1590 defaulted missing payment history item currency to `'USD'`.
- **After:** Preserves empty/unknown currency without stamping `'USD'`, and renders `'Historical amount not recorded'` / `'المبلغ التاريخي غير مسجّل'` when no historical amount exists on a Pro subscription. Covered by `verify_protocol_audit_repairs.mjs` #9.

## 3. Static UI Safety Findings
- `window.alert` / `window.confirm` / `window.prompt`: **0 occurrences** across `app/`, `components/`, `hooks/`.
- `dangerouslySetInnerHTML` / `innerHTML` / `outerHTML` / `document.write`: **0 occurrences** (only a code comment noting safe rendering without `dangerouslySetInnerHTML`).
- `TODO` / `FIXME` / `HACK`: **0 occurrences**.
- Empty `.catch(() => {})` calls exist in client UI (`app/page.tsx:343` referral click beacon, `app/miniapp/page.tsx:2001` clipboard copy, `components/MiniAppOpenRoomsTab.tsx:273,283,289`, public card view beacons) — benign best-effort analytics/clipboard interactions, not financial or auth mutations.

## 4. Known UI Audit Gaps (Must Verify in Staging Browser Pass)
1. End-to-end click-through on mobile (`390x844`) & desktop (`1280x800`) RTL/LTR across `OwnerWorkspace.tsx`, `MemberWorkspace.tsx`, `CommunityConnectionCenter.tsx`, and `/miniapp`.
2. Visual verification of Whop checkout redirect, cancellation confirmation states, and live Discord/Telegram readiness badges once staging credentials are connected.
3. ESLint check on massive UI files (`PricingPlansSection.tsx`, `OwnerWorkspace.tsx`, `MemberWorkspace.tsx`, `CommunityConnectionCenter.tsx`) — deferred to dedicated CI runner due to container `eslint .` timeout (`F-NEW-18`).
