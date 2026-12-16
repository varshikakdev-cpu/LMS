# HOTTN V1.0 — Independent Post-Stabilization Functional Acceptance Report

**Date:** 2026-12-16  
**Stabilization Branch:** `stabilization/v1.0.1-defect-remediation`  
**Main Baseline:** `fc66b035` (original audit reports) | Live Prod: `8755de590deacd7429b09c013e15c554beeaeadf`

---

## 1. Final Decisions

1. **`SAFE TO MERGE` (branch `stabilization/v1.0.1-defect-remediation` → `main`): `YES`**  
   - All TypeScript (`0 errors`), ESLint (`0 errors`), and **415 / 415** unit & guard test files (**5,377 / 5,377** tests) pass, and all changes are strictly scoped to confirmed defect fixes with zero new features or DB schema mutations.
2. **`COMMERCIAL RELEASE`: `CONDITIONAL GO`**  
   - **Not `GO` yet** until the branch is deployed to `https://hottn.com/`, `OPS-01` (`sb_publishable_` + `sb_secret_` rebuild), `OPS-02` (Resend `200 OK` test event), `OPS-03` (live Razorpay sandbox checkout), `OPS-05` (pilot academy UAT), and post-deploy mobile/pricing browser verification are completed.

---

## 2. Build, Runtime & Testing Evidence

| Check | Result | Evidence & Notes |
| :--- | :---: | :--- |
| **TypeScript (`tsc -p tsconfig.app.json --noEmit`)** | **PASS (0 errors)** | Verified after final edit |
| **ESLint (`npm run lint`)** | **PASS (0 errors)** | 853 pre-existing warnings in `.opencode/skills/` and legacy test files |
| **Unit & Guard Suite (`npm run test:unit`)** | **PASS (415/415 files, 5,377/5,377 tests)** | Includes `stabilization-v1-0-regressions.test.ts` (6 tests), `sales-gate-contract.test.ts` (26 tests), `unbounded-read-guard.test.ts`, `phantom-column-guard.test.ts` |
| **Local Production Build (`next build`)** | **BLOCKED LOCALLY** | Local Turbopack hit macOS worker spawn failure; `npx next build --webpack` compiled bundles but timed out prerendering DB-backed pages (`/platform/revenue`, `/platform/bank-accounts`, `/platform-pricing`) because local Supabase stack (`supabase status`) failed with `inbucket in supabase/config.toml is no longer supported`. Added `export const dynamic = 'force-dynamic'` to `platform-pricing/page.tsx`. |
| **Compiled App Startup & Authenticated E2E** | **NOT TESTED LOCALLY** | Blocked by absence of local Supabase stack (`config.toml` `inbucket` error) and restriction against mutating production Supabase |

---

## 3. Complete Disposition of All 21 Original Defects (`DEF-001` – `DEF-021`)

| Defect ID | Original Severity | Disposition | Root Cause & Correction / Evidence |
| :--- | :---: | :--- | :--- |
| **DEF-001** | **P0** | **PARTIALLY RESOLVED** | Wired `handleRazorpayCheckout` in `checkout-form.tsx`, added `assertSalesOpen()` in `create-order/route.ts` (preventing stranded captured payments if sales close mid-checkout), `m9_transition_payment_order` in `verify` & `webhook/razorpay`, and `lib/payments/m9/razorpay-fulfillment.ts` (idempotent `transactions` insert + prod `SANDBOX` guard). Unit-verified; **live Razorpay sandbox E2E pending deploy (`OPS-03`)**. |
| **DEF-002** | **P1** | **VERIFIED RESOLVED** | Enforced `authorizeAristotleMode` in `app/api/chat/aristotle/route.ts` (`403` during active exam). Verified via regression test & independent QA audit. |
| **DEF-003** | **P1** | **PARTIALLY RESOLVED** | Fixed `unstable_cache` empty-cache poisoning in `lib/plans/public-plans.ts`, added `force-dynamic` to `platform-pricing/page.tsx`, and added `pricing-empty-state` in `pricing-display.tsx`. Live `/en/pricing` plan rendering **pending deploy with valid `sb_secret_` key (`OPS-01`)**. |
| **DEF-004** | **P1** | **PARTIALLY RESOLVED** | Implemented `components/public/mobile-nav-drawer.tsx` (`<lg` drawer, Escape close) in `navbar.tsx`. Code-verified; **live `360px`/`390px` browser re-test pending deploy**. |
| **DEF-005** | **P1** | **VERIFIED RESOLVED** | Fixed `crm_leads` → `education_leads`, fixed major-unit INR conversion (`Math.round(netRevenueMajor * 100)`), and added `Reports & BI` to `components/app-sidebar.tsx`. Verified via regression test. |
| **DEF-006** | **P1** | **VERIFIED RESOLVED** | Added `assignCourseAuthor` in `app/actions/admin/courses.ts` (tenant + active teacher/admin validation) and inline selector in `courses-table.tsx`. Verified via regression test. |
| **DEF-007** | **P1** | **VERIFIED RESOLVED** | Enforced `role === 'teacher' && course.author_id !== userId` in `app/actions/teacher/ai-presentation.ts`. Verified via regression test. |
| **DEF-008** | **P1** | **ACCEPTED LIMITATION** | `components/marketplace/cart-view.tsx` now accurately reads `'Gateway Required for Paid Cart'` instead of `'Checkout (Coming Soon)'`. Multi-item marketplace paid checkout remains **PARTIALLY WORKING / UI-gated** in V1.0. |
| **DEF-009** | **P2** | **PARTIALLY RESOLVED** | Added `lp()` locale prefix to all links in `components/public/navbar.tsx` (eliminates navbar `307` prefetch churn & `/es`→`/en` drops). `footer.tsx` and login `<Link>` still rely on middleware redirect. |
| **DEF-010** | **P2** | **PARTIALLY RESOLVED** | Moved desktop nav breakpoint to `lg` and added `truncate`/`min-w-0`/`shrink-0` in `navbar.tsx` to fix `/ta` `390px` overlap & `768px` crowding. Incomplete `ta`/`es` footer keys remain **DEFERRED**. |
| **DEF-011** | **P2** | **DEFERRED** | `app/api/invoices/[invoiceNumber]/route.ts` manual-only HTML invoices and legacy `user_roles` check remain deferred to `V1.0.x` billing backlog. |
| **DEF-012** | **P2** | **VERIFIED RESOLVED** | Added `paymentAuthLimiter.check(30, user.id)` and `.eq('tenant_id', tenantId)` on `lessons` in `app/api/student/offline-sync/route.ts`. Verified via `milestone16-offline-learning.test.ts` & `unbounded-read-guard.test.ts`. |
| **DEF-013** | **P2** | **VERIFIED RESOLVED** | `/api/cron/onboarding-drip` omitted from `vercel.json`, resolved operationally on VPS via `OPS-04` (`scripts/run-onboarding-cron.sh`, live `status=200`). |
| **DEF-014** | **P2** | **DEFERRED** | Duplicate unreachable `/dashboard/teacher/revenue/page.tsx` left untouched to avoid unintended route-delete risk during stabilization. |
| **DEF-015** | **P2** | **ACCEPTED LIMITATION** | M18 Presentation Studio generates slides, visual cues, and narrator scripts with Web Speech rehearsal — **MP4 video rendering is not implemented in V1.0**. |
| **DEF-016** | **P3** | **DEFERRED** | `components/gamification/streak-calendar.tsx` synthetic 7-day dot derivation deferred to `V1.0.x`. |
| **DEF-017** | **P3** | **VERIFIED RESOLVED** | Updated `components/call-to-action.tsx` links to `/create-school` and `/contact` and replaced Lorem Ipsum copy. |
| **DEF-018** | **P3** | **DEFERRED** | Unused `components/public/video-player-mock.tsx` deferred for cleanup. |
| **DEF-019** | **P3** | **DEFERRED** | Homepage feature card #2 missing description and 4 identical `"Compare all plans"` link labels deferred to `V1.0.x` copy pass. |
| **DEF-020** | **P3** | **PARTIALLY RESOLVED** | Fixed nested `<button>` inside `<a>` on `app/[locale]/offline/page.tsx`. `/en/courses` `<select>` `aria-label`s remain **DEFERRED**. |
| **DEF-021** | **P3** | **DEFERRED** | English-only AI prompts in Academy Manager/Marketing/BI and `/dashboard/student/ai-assistant` MCP card UX deferred to `V1.1.x`. |

---

## 4. Original vs. Post-Stabilization Feature Assessment (25 Feature Groups)

| Classification | Original Audit | Post-Stabilization | Notes |
| :--- | :---: | :---: | :--- |
| **WORKING** | 9 | **11** | `F-012` (Admin Reports/BI) & `F-023` (Offline Sync) elevated after fixes + unit verification |
| **PARTIALLY WORKING** | 11 | **11** | `F-003` (Pricing) & `F-017` (Razorpay) elevated from `BROKEN` to `PARTIALLY WORKING` pending live deploy/sandbox E2E; `F-004` (Marketplace Cart) reclassified from `UI ONLY` |
| **BROKEN** | 3 | **0** | All 3 code-level blockers (`F-003`, `F-012`, `F-017`) fixed on branch |
| **UI ONLY** | 1 | **0** | `F-004` updated with accurate gateway notice |
| **MOCK / PLACEHOLDER** | 0 | **0** | Isolated mock fallbacks (`cloudflare-stream`, `cloudflare-adapter`, `streak-calendar`) documented |
| **CONFIGURATION BLOCKED** | 0 | **2** *(operational overlay)* | Live Resend signed webhook (`OPS-02`) & live Razorpay sandbox E2E (`OPS-03`) pending deploy/external test |
| **NOT TESTED** | 1 | **1** | `F-022` (unreachable duplicate `/dashboard/teacher/revenue`) + authenticated Playwright E2E blocked by local Supabase config |

---

## 5. Remaining Operational Blockers (`OPS-01` – `OPS-08`)
- **`OPS-01` (P0):** Rebuild & deploy VPS with `sb_publishable_` + `sb_secret_` before disabling Supabase legacy JWT keys.
- **`OPS-02` (P0):** Confirm genuine `200 OK` signed test event in Resend Dashboard → Webhooks.
- **`OPS-03` (P0):** Execute end-to-end Razorpay sandbox checkout in isolated test academy after deploy.
- **`OPS-05` (P1):** Complete pilot academy UAT walkthrough.
- **`OPS-06`–`OPS-08` (P2/P3):** VPS Node 22 upgrade, `npm run verify:cloud` (`SUPABASE_ACCESS_TOKEN`), and root `scripts/setup-vps-nginx.sh` execution.

---

## 6. Deployment & Rollback Instructions (Pending Founder Approval)
- **Deploy:**
  1. Merge `stabilization/v1.0.1-defect-remediation` → `main` and push.
  2. Ensure `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY=sb_publishable_...` and `SUPABASE_SERVICE_ROLE_KEY=sb_secret_...` are set in `/home/hottn/htdocs/hottn.com/.env.local`.
  3. `rsync` to VPS and run `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=$(git rev-parse HEAD) npm run build && (pm2 delete hottn-lms || true) && pm2 start ecosystem.config.cjs && pm2 save`.
- **Rollback:**
  1. `git checkout 8755de590deacd7429b09c013e15c554beeaeadf` (or `fc66b035`), `rsync` to VPS, rebuild with `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=<prev-sha>`, and restart PM2.
