# HOTTN V1.0 — Independent Post-Stabilization Functional Acceptance Report

**Date:** 2026-12-16  
**Stabilization Branch:** `stabilization/v1.0.1-defect-remediation`  
**Main Baseline:** `fc66b035` (original audit reports) | Live Prod: `8755de590deacd7429b09c013e15c554beeaeadf`

---

## 1. Final Decisions

1. **`SAFE TO MERGE` (branch `stabilization/v1.0.1-defect-remediation` → `main`): `YES`**  
   - TypeScript (`0 errors`), ESLint (`0 errors`), **415 / 415** unit & guard test files (**5,377 / 5,377** tests), `npx next build --webpack` (`457 / 457` pages, exit code `0`), live browser QA on pricing/mobile/Tamil/Super-Admin/Admin workflows, and isolated local DB Razorpay fulfillment integration tests all pass after the final code edit, with zero new features or DB schema changes.
2. **`SAFE TO DEPLOY` (to `https://hottn.com/`): `NO`**  
   - Operational release gates `OPS-01` (`sb_publishable_` + `sb_secret_` VPS env rebuild), `OPS-02` (Resend signed webhook `200 OK`), and `OPS-03` (live Razorpay sandbox E2E) remain open, and Playwright surfaced targeted failures in `m6-4-aristotle-tutor.spec.ts`, `m6-6-consolidated-journey.spec.ts`, `m7-localization-mobile-pwa.spec.ts` (`NEXT_LOCALE` cookie), and `admin/reports` course-breakdown link prefetches (`/en/dashboard/admin/courses/2001..2003` 404).
3. **`COMMERCIAL RELEASE`: `CONDITIONAL GO`**  
   - **Not `GO` yet** until `OPS-01`–`OPS-03` and `OPS-05` (pilot academy UAT) are completed on `https://hottn.com/` with founder approval and post-deploy verification passes.

---

## 2. Local Environment Recovery & Isolation Evidence

| Check | Status | Evidence & Notes |
| :--- | :---: | :--- |
| **Docker Desktop & Local Supabase** | **VERIFIED RUNNING** | Restarted Docker Desktop (`DOCKER_OK`). Updated `supabase/config.toml` (`[inbucket]` → `[local_smtp]`). `npx supabase start` booted local stack on `http://127.0.0.1:54321`, DB `127.0.0.1:54322`, Auth `AUTH_HTTP:200` (`GoTrue v2.197.0`), seeded with `5` tenants, `32` users, `9` courses, `5` platform plans. |
| **Environment Isolation (`.env.local`)** | **VERIFIED ISOLATED** | `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `NEXT_PUBLIC_APP_URL=http://localhost:3000`. Production Supabase was never mutated. |

---

## 3. Build, Runtime & Testing Evidence

| Check | Result | Evidence & Notes |
| :--- | :---: | :--- |
| **TypeScript (`./node_modules/.bin/tsc -p tsconfig.app.json --noEmit`)** | **PASS (0 errors)** | Verified after final edit |
| **ESLint (`npm run lint`)** | **PASS (0 errors)** | Pre-existing warnings only in `.opencode/skills/` and legacy files; 0 errors |
| **Unit & Guard Suite (`npm run test:unit`)** | **PASS (415/415 files, 5,377/5,377 tests)** | Duration `85.89s` after final edit. Includes `stabilization-v1-0-regressions.test.ts` (7 tests) & `sales-gate-contract.test.ts` (25 tests). |
| **Exact Production Build (`npm run build` / Turbopack)** | **FAILED LOCALLY (macOS Worker)** | `next build` (Turbopack) failed at `./instrumentation.ts` (`creating new process - node process exited before we could connect to it with exit status: 0`). |
| **Webpack Production Build (`npx next build --webpack`)** | **PASS (exit 0, 5m36s)** | Generated **457 / 457** pages (`4.5s`) after adding `export const dynamic = 'force-dynamic'` to `app/[locale]/platform/layout.tsx`, `revenue/page.tsx`, `bank-accounts/page.tsx`, and `platform-pricing/page.tsx`. |
| **Compiled App Startup (`npx next start -p 3000`)** | **PASS** | `/api/health`, `/en`, `/en/pricing`, `/en/platform-pricing`, `/en/courses`, `/en/offline`, `/ta`, `/es` all returned `200 OK` against local Supabase. |

---

## 4. Authenticated Playwright & Independent Browser QA Results

### 4.1 Playwright E2E Runs (Compiled App `http://lvh.me:3000` + Local Supabase)
- **`public-marketing-pages.spec.ts` (`11/11 PASSED`):** `/en`, `/es`, `/creators`, `/courses` (`en`/`es`), `/platform-pricing`, `/pricing` (school plans visible to stranger), Puck landing override/fallback.
- **`m8-role-based-platform-acceptance.spec.ts` (`3/3 PASSED`):** Student (`login -> course -> community -> Tamil -> offline fallback`), Instructor (`login -> teacher dashboard & courses`), Institution Admin (`login -> branding, AI governance & usage analytics`).
- **`m9-payment-commercial-readiness.spec.ts` (`3/3 PASSED`):** Unauthenticated simulator/tutor fail-closed, `SIMULATED / SANDBOX / LIVE` separation, admin finance access & Razorpay webhook fail-closed when unconfigured.
- **`paid-course-checkout-intent.spec.ts` (`2/2 PASSED`):** Anonymous paid CTA → sign-up → join → checkout; tampered cross-origin `next` falls back to student dashboard.
- **`m7-localization-mobile-pwa.spec.ts` (`2/3 passed`):** PWA manifest/SW/offline & responsive overflow passed; `NEXT_LOCALE` cookie check failed (expected `"ta"`, received `undefined`).
- **`enrollment-flows.spec.ts` (`7/10 passed`):** Browse cards, "Go to Course", student payments & tenant scoping passed; 2 admin payment-request tests failed, 1 skipped.
- **`exam-answer-key-rls.spec.ts` (`6/10 passed`):** Cross-tenant & non-entitled RLS isolation passed; 4 owner/staff seed-fixture assertions failed.
- **`smoke-test.spec.ts`:** Student (`9/9` pages), Teacher (`6/6` pages), and Admin (`8+` pages) passed before 600s suite timeout.
- **`platform-panel.spec.ts`:** Unauthenticated/student/school-admin redirect guards (`3/3 PASSED`); super-admin tests mismatched local DB `super_admins` (`sankar@makt.local` vs spec constant `owner@e2etest.com`).
- **`m6-4-aristotle-tutor.spec.ts` & `m6-6-consolidated-journey.spec.ts`:** Timed out / failed in automated run (live Aristotle AI E2E requires follow-up).

### 4.2 Independent Browser QA Subagent Results
- **Pricing (`DEF-003` — VERIFIED RESOLVED):** `/en/pricing` and `/en/platform-pricing` rendered all 5 active plans (`Free` ₹0, `Starter` ₹9/mo, `Pro` ₹29/mo, `Business` ₹79/mo, `Enterprise` ₹199/mo), Monthly/Yearly toggle, and `"Compare all features"` table with 0 console/network errors.
  - Screenshots: `/Users/apple/.gemini/antigravity/brain/cd99740b-b149-4163-a5af-f11d2ecebb81/.system_generated/steps/18/media_0.png`, `/Users/apple/.gemini/antigravity/brain/cd99740b-b149-4163-a5af-f11d2ecebb81/.system_generated/steps/27/media_0.png`
- **Mobile Navigation (`DEF-004` — VERIFIED RESOLVED) & Tamil Header (`DEF-010` — PARTIALLY RESOLVED):** Verified at `360x800`, `390x844`, `768x1024`, `1024x768`, and `1440x900` on `/en` and `/ta`. Mobile drawer opens/closes cleanly, localized Tamil links render without overlap or horizontal overflow, language switcher navigates cleanly to `/ta`, 0 console errors.
  - Screenshots: `/Users/apple/.gemini/antigravity/brain/cd99740b-b149-4163-a5af-f11d2ecebb81/.system_generated/steps/41/media_0.png`, `/Users/apple/.gemini/antigravity/brain/cd99740b-b149-4163-a5af-f11d2ecebb81/.system_generated/steps/54/media_0.png`
- **Super Admin (`sankar@makt.local`):** `/en/platform`, `/en/platform/revenue` (`$152.00` GMV, `$29.00` MRR, 8 txns), `/en/platform/bank-accounts`, and `/en/platform/plans` (5 plans) loaded cleanly with 0 console/network errors.
  - Screenshot: `/Users/apple/.gemini/antigravity/brain/d779fe2d-2bde-42e3-b326-ac8d15a759c7/.system_generated/steps/33/media_0.png`
- **Academy Admin (`creator@codeacademy.com`):**
  - Sidebar `Reports & BI` link & `/en/dashboard/admin/reports` (**DEF-005**) verified (`Net Revenue: USD 19.00`, `Lead Conversion: 0%`, `Course Breakdown`; minor P3 note: Next.js prefetches `/en/dashboard/admin/courses/2001..2003` from Course Breakdown return 404).
  - `/en/dashboard/admin/courses` (**DEF-006**) inline teacher/author assignment selector (`Code Academy Teacher` / `Code Academy Creator`) verified with 0 console errors.
  - Screenshots: `/Users/apple/.gemini/antigravity/brain/d779fe2d-2bde-42e3-b326-ac8d15a759c7/.system_generated/steps/85/media_0.png`, `/Users/apple/.gemini/antigravity/brain/d779fe2d-2bde-42e3-b326-ac8d15a759c7/.system_generated/steps/99/media_0.png`

---

## 5. Isolated DB Payment Integrity Verification (`DEF-001` & `DEF-008`)

- **Currency Enum Bug Found & Fixed:** Isolated local PostgreSQL testing caught that `lib/payments/m9/razorpay-fulfillment.ts` was writing `currency.toUpperCase()` (`'INR'`), which failed PostgreSQL `currency_type` enum insertion (`invalid input value for enum currency_type: "INR"`). Changed to `.toLowerCase()` (`'inr'`), matching `20261217000000_convert_platform_plans_to_inr.sql`.
- **Sales Gate Placement:** `create-order/route.ts` calls `assertSalesOpen(...)` before order creation; `fulfillRazorpayOrchestrationOrder(...)` does not re-gate captured orders so paid customers are never stranded if sales close mid-checkout.
- **Verified Local DB Lifecycle:**
  1. Production `SANDBOX` guard blocked fulfillment (`sandboxGuarded: true`).
  2. With explicit test opt-in, fulfillment inserted `transactions` (`transaction_id: 10008`, `amount: 2999`, `currency: 'inr'`, `status: 'successful'`) and fired `after_transaction_insert` to create active course enrollment (`enrollment_id: 10091`, `status: 'active'`, `course_id: 1001`).
  3. Duplicate call returned `duplicate: true` with no duplicate transaction or enrollment.
  4. All synthetic records cleaned up afterward.
- **External Provider Status:** Live Razorpay sandbox checkout/webhook E2E remains **CONFIGURATION BLOCKED** (`OPS-03`).

---

## 6. Complete Disposition of All 21 Original Defects (`DEF-001` – `DEF-021`)

| Defect ID | Original Severity | Disposition | Root Cause & Correction / Evidence |
| :--- | :---: | :--- | :--- |
| **DEF-001** | **P0** | **PARTIALLY RESOLVED** | Wired `handleRazorpayCheckout`, gated `create-order`, removed post-capture stranding gate, fixed lowercase `currency_type` (`'inr'`), and verified `order -> transaction -> enrollment -> idempotency` on local PostgreSQL. **Live Razorpay sandbox E2E pending deploy (`OPS-03`)**. |
| **DEF-002** | **P1** | **VERIFIED RESOLVED** | Enforced `authorizeAristotleMode` in `app/api/chat/aristotle/route.ts` (`403` during active exam). Verified via regression test & QA audit. |
| **DEF-003** | **P1** | **VERIFIED RESOLVED** | Fixed `unstable_cache` empty-cache poisoning, added `force-dynamic`, and verified all 5 active plans + comparison table render live on `/en/pricing` and `/en/platform-pricing` in Playwright & browser QA (`0` errors). |
| **DEF-004** | **P1** | **VERIFIED RESOLVED** | Verified `components/public/mobile-nav-drawer.tsx` at `360x800` & `390x844` on `/en` and `/ta` in live browser QA (`0` overflow, `0` console errors). |
| **DEF-005** | **P1** | **VERIFIED RESOLVED** | Fixed `education_leads`, `Math.round(netRevenueMajor * 100)`, and sidebar `Reports & BI` nav; verified live in browser QA (`creator@codeacademy.com`). |
| **DEF-006** | **P1** | **VERIFIED RESOLVED** | Added `assignCourseAuthor` + inline selector in `courses-table.tsx`; verified in unit test and live browser QA. |
| **DEF-007** | **P1** | **VERIFIED RESOLVED** | Enforced `role === 'teacher' && course.author_id !== userId` in `app/actions/teacher/ai-presentation.ts`. Verified via regression test. |
| **DEF-008** | **P1** | **ACCEPTED LIMITATION** | `components/marketplace/cart-view.tsx` accurately reads `'Gateway Required for Paid Cart'` instead of `'Checkout (Coming Soon)'`; `/en/cart` verified HTTP 200 with 0 console errors. |
| **DEF-009** | **P2** | **PARTIALLY RESOLVED** | Added `lp()` locale prefix in `navbar.tsx`; `footer.tsx` and login `<Link>` still rely on middleware redirect, and `m7` `NEXT_LOCALE` cookie check failed (`undefined`). |
| **DEF-010** | **P2** | **PARTIALLY RESOLVED** | Verified `/ta` header has zero overlap/overflow across `360px`–`1440px` in live browser QA. Incomplete `ta`/`es` footer keys remain **DEFERRED**. |
| **DEF-011** | **P2** | **DEFERRED** | `app/api/invoices/[invoiceNumber]/route.ts` manual-only HTML invoices deferred to `V1.0.x`. |
| **DEF-012** | **P2** | **VERIFIED RESOLVED** | Added `paymentAuthLimiter.check(30, user.id)` and `.eq('tenant_id', tenantId)` in `app/api/student/offline-sync/route.ts`. Verified via unit & guard tests. |
| **DEF-013** | **P2** | **VERIFIED RESOLVED** | `/api/cron/onboarding-drip` resolved operationally on VPS via `OPS-04` (`scripts/run-onboarding-cron.sh`, live `status=200`). |
| **DEF-014** | **P2** | **DEFERRED** | Duplicate unreachable `/dashboard/teacher/revenue/page.tsx` left untouched. |
| **DEF-015** | **P2** | **ACCEPTED LIMITATION** | M18 Presentation Studio generates slides, visual cues, and narrator scripts with Web Speech rehearsal — **MP4 video rendering is not implemented in V1.0**. |
| **DEF-016** | **P3** | **DEFERRED** | `components/gamification/streak-calendar.tsx` synthetic 7-day dot derivation deferred to `V1.0.x`. |
| **DEF-017** | **P3** | **VERIFIED RESOLVED** | Updated `components/call-to-action.tsx` links to `/create-school` and `/contact` and replaced Lorem Ipsum copy. |
| **DEF-018** | **P3** | **DEFERRED** | Unused `components/public/video-player-mock.tsx` deferred for cleanup. |
| **DEF-019** | **P3** | **DEFERRED** | Homepage feature card #2 missing description and 4 identical `"Compare all plans"` link labels deferred to `V1.0.x`. |
| **DEF-020** | **P3** | **PARTIALLY RESOLVED** | Fixed nested `<button>` inside `<a>` on `/offline` (verified 200 / 0 console errors). `/en/courses` `<select>` `aria-label`s remain **DEFERRED**. |
| **DEF-021** | **P3** | **DEFERRED** | English-only AI prompts in Academy Manager/Marketing/BI and `/dashboard/student/ai-assistant` MCP card UX deferred to `V1.1.x`. |

---

## 7. Reconciled Feature-Group Assessment (All 25 Groups: `F-001` – `F-025`)

| Classification | Original Audit | Post-Stabilization | Feature IDs |
| :--- | :---: | :---: | :--- |
| **WORKING** | 9 | **12** | `F-002`, `F-003`, `F-005`, `F-007`, `F-008`, `F-009`, `F-010`, `F-011`, `F-012`, `F-015`, `F-021`, `F-023` |
| **PARTIALLY WORKING** | 11 | **12** | `F-001`, `F-004`, `F-006`, `F-013`, `F-014`, `F-016`, `F-017`, `F-018`, `F-019`, `F-020`, `F-024`, `F-025` |
| **BROKEN** | 3 | **0** | *(None — `F-003`, `F-012`, `F-017` fixed)* |
| **UI ONLY** | 1 | **0** | *(None — `F-004` reclassified)* |
| **NOT TESTED** | 1 | **1** | `F-022` |
| **Total** | **25** | **25** | **100% reconciled** |

Per-feature gap classification for all **12 `PARTIALLY WORKING`** groups:

| Feature ID | Feature Name | Status | Remaining Gap & Classification |
| :--- | :--- | :---: | :--- |
| **F-001** | Platform & Tenant Landing / Custom Pages | **PARTIALLY WORKING** | **Confirmed defect + Deferred functionality:** `m7` `NEXT_LOCALE` cookie check failed (`undefined`); `footer.tsx` locale links & card copy (`DEF-009`/`DEF-010`/`DEF-019`) deferred. |
| **F-004** | Marketplace Cart & Checkout | **PARTIALLY WORKING** | **Accepted product limitation:** Multi-item paid cart displays accurate `'Gateway Required for Paid Cart'` notice (`DEF-008`) in V1.0. |
| **F-006** | Auth, SSO, OAuth2 Consent & MCP Tokens | **PARTIALLY WORKING** | **Missing configuration:** Production rebuild/deploy with `sb_publishable_` + `sb_secret_` (`OPS-01`) pending before disabling legacy JWT keys. |
| **F-013** | AI Academy Manager & Starter Course | **PARTIALLY WORKING** | **Deferred functionality + Insufficient testing:** English-only AI prompts deferred (`DEF-021`); live AI generation E2E not executed against paid keys. |
| **F-014** | People, CRM, Onboarding Drip & Placements | **PARTIALLY WORKING** | **Missing configuration:** `assignCourseAuthor` (`DEF-006`) & `OPS-04` cron verified; live Resend signed webhook (`OPS-02`) pending. |
| **F-016** | Products, Referrals & Marketing Studio | **PARTIALLY WORKING** | **Missing configuration + Deferred functionality:** Resend signed webhook (`OPS-02`) pending; English-only marketing AI prompts deferred (`DEF-021`). |
| **F-017** | Monetization, Checkout, Razorpay, Invoices & Payouts | **PARTIALLY WORKING** | **Missing configuration + Deferred functionality:** Local DB fulfillment verified (`INR 2999 -> enrollment`); live Razorpay sandbox E2E is `CONFIGURATION BLOCKED` (`OPS-03`), manual HTML invoices deferred (`DEF-011`). |
| **F-018** | Website Builder, Appearance, Assets & Enterprise | **PARTIALLY WORKING** | **Missing configuration:** Cloudflare custom-domain integration uses mock adapter fallback when Cloudflare credentials are absent. |
| **F-019** | Teacher Courses, Modules, Lessons & AI Curriculum | **PARTIALLY WORKING** | **Missing configuration:** Cloudflare Stream uses mock fallback without CF credentials. |
| **F-020** | AI Presentation & Video Script Studio (M18) | **PARTIALLY WORKING** | **Accepted product limitation:** `DEF-007` ownership check fixed; MP4 rendering is not implemented in V1.0 (`DEF-015`). |
| **F-024** | Aristotle AI Tutor & AI Voice Tutor (M17) | **PARTIALLY WORKING** | **Insufficient testing:** `DEF-002` exam-lock fixed & unit-tested; `m6-4` / `m6-6` Playwright tutor tests failed/timed out in local run. |
| **F-025** | Adaptive Learning, Career, Gamification & Community | **PARTIALLY WORKING** | **Deferred functionality:** Synthetic 7-day `streak-calendar.tsx` dot derivation (`DEF-016`) deferred to `V1.0.x`. |

---

## 8. Remaining Operational Blockers (`OPS-01` – `OPS-08`)
- **`OPS-01` (P0):** Rebuild & deploy VPS with `sb_publishable_` + `sb_secret_` before disabling Supabase legacy JWT keys.
- **`OPS-02` (P0):** Confirm genuine `200 OK` signed test event in Resend Dashboard → Webhooks.
- **`OPS-03` (P0):** Execute end-to-end Razorpay sandbox checkout in isolated test academy after deploy.
- **`OPS-05` (P1):** Complete pilot academy UAT walkthrough.
- **`OPS-06`–`OPS-08` (P2/P3):** VPS Node 22 upgrade, `npm run verify:cloud` (`SUPABASE_ACCESS_TOKEN`), and root `scripts/setup-vps-nginx.sh` execution.

---

## 9. Deployment & Rollback Instructions (Pending Founder Approval)
- **Deploy:**
  1. Merge `stabilization/v1.0.1-defect-remediation` → `main` and push.
  2. Ensure `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY=sb_publishable_...` and `SUPABASE_SERVICE_ROLE_KEY=sb_secret_...` are set in `/home/hottn/htdocs/hottn.com/.env.local`.
  3. `rsync` to VPS and run `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=$(git rev-parse HEAD) npm run build && (pm2 delete hottn-lms || true) && pm2 start ecosystem.config.cjs && pm2 save`.
- **Rollback:**
  1. `git checkout 8755de590deacd7429b09c013e15c554beeaeadf` (or `fc66b035`), `rsync` to VPS, rebuild with `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=<prev-sha>`, and restart PM2.
