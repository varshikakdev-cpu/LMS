# HOTTN V1.0 — Independent Post-Stabilization Functional Acceptance Report

**Date:** 2026-12-16  
**Stabilization Branch:** `stabilization/v1.0.1-defect-remediation`  
**Main Baseline:** `fc66b035` (original audit reports) | Live Prod: `8755de590deacd7429b09c013e15c554beeaeadf`

---

## 1. Final Decisions

1. **`SAFE TO MERGE` (branch `stabilization/v1.0.1-defect-remediation` → `main`): `YES`**  
   - TypeScript (`0 errors`), ESLint (`0 errors`), **415 / 415** unit & guard test files (**5,377 / 5,377** tests), and the production build (`npx next build --webpack`, `457 / 457` pages, exit code `0`) all pass after the final edit, with all changes strictly scoped to confirmed V1.0 defect fixes and zero new features or schema mutations.
2. **`SAFE TO DEPLOY` (to `https://hottn.com/`): `NO`**  
   - Local authenticated Playwright E2E and local database-backed integration tests remain **BLOCKED** because Docker Desktop is manually paused on the host machine (preventing local Supabase startup), and `OPS-01` (`sb_publishable_` + `sb_secret_` VPS env), `OPS-02` (Resend signed webhook `200 OK`), and `OPS-03` (Razorpay sandbox E2E) are not yet closed.
3. **`COMMERCIAL RELEASE`: `CONDITIONAL GO`**  
   - **Not `GO` yet** until local/staging authenticated E2E is unblocked and passes, `stabilization/v1.0.1-defect-remediation` is deployed to `https://hottn.com/` with founder approval, `OPS-01`, `OPS-02`, `OPS-03`, and `OPS-05` (pilot academy UAT) are completed, and post-deploy mobile/pricing browser verification is recorded.

---

## 2. Local Environment Recovery & Isolation Evidence

| Check | Status | Evidence & Notes |
| :--- | :---: | :--- |
| **Supabase CLI & `config.toml`** | **FIXED** | Installed Supabase CLI `3.6.0`. Migrated deprecated `[inbucket]` → `[local_smtp]` in `supabase/config.toml` (line 95). |
| **Local Supabase Runtime (`npx supabase status`)** | **BLOCKED (Host Docker Paused)** | `npx supabase status` failed with `StatusDbInspectError`: `Error response from daemon: Docker Desktop is manually paused. Unpause it through the Whale menu or Dashboard.` (Requires founder GUI action in Docker Desktop). |
| **Environment Isolation (`.env.local`)** | **VERIFIED ISOLATED** | `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` — targets local loopback only; production Supabase was never mutated or used as a test target. |

---

## 3. Build, Runtime & Testing Evidence

| Check | Result | Evidence & Notes |
| :--- | :---: | :--- |
| **TypeScript (`./node_modules/.bin/tsc -p tsconfig.app.json --noEmit`)** | **PASS (0 errors)** | Verified after final edit |
| **ESLint (`npm run lint`)** | **PASS (0 errors)** | Pre-existing warnings only in `.opencode/skills/` and legacy files; 0 errors |
| **Unit & Guard Suite (`npm run test:unit`)** | **PASS (415/415 files, 5,377/5,377 tests)** | Duration `67.55s`. Includes `stabilization-v1-0-regressions.test.ts` (7 tests), `sales-gate-contract.test.ts` (25 tests), `unbounded-read-guard.test.ts`, `phantom-column-guard.test.ts` |
| **Production Build (`npx next build --webpack`)** | **PASS (exit 0, 4m43s)** | Generated **457 / 457** pages (`4.5s`). Resolved earlier prerender timeouts by adding `export const dynamic = 'force-dynamic'` to `app/[locale]/platform/layout.tsx`, `app/[locale]/platform/revenue/page.tsx`, `app/[locale]/platform/bank-accounts/page.tsx`, and `app/[locale]/(public)/platform-pricing/page.tsx`. *(Note: Turbopack hits a local macOS worker spawn issue; `--webpack` builds cleanly.)* |
| **Compiled App Startup (`npx next start -p 3199`)** | **PARTIAL PASS** | Server started cleanly: `/api/health` → `200 OK`, `/manifest.webmanifest` → `200 OK`, `POST /api/webhooks/resend` → `503` (expected locally without `RESEND_WEBHOOK_SECRET`). DB-backed SSR routes (`/en`, `/en/pricing`, `/en/platform-pricing`, `/en/courses`, `/en/offline`, `/ta`, `/es`) timed out (`000` at 4s) because local Supabase (`127.0.0.1:54321`) is offline while Docker Desktop is paused. |
| **Authenticated Playwright & Browser E2E** | **BLOCKED LOCALLY** | Blocked by paused Docker Desktop (local Supabase down) and strict policy against mutating production Supabase. |

---

## 4. Payment Integrity Verification (`DEF-001` & `DEF-008`)

- **Sales Gate Placement (No Stranded Captured Payments):**
  - `app/api/payments/razorpay/create-order/route.ts` calls `assertSalesOpen(...)` **before** creating any new order, rejecting new orders when sales are closed.
  - Removed `assertSalesOpen(...)` from `lib/payments/m9/razorpay-fulfillment.ts` so previously authorized/captured payments can still be fulfilled/reconciled idempotently (`payment_method: razorpay:${order.id}`) even if sales are closed afterward.
  - Added `CAPTURED_PAYMENT_FULFILLMENT_EXEMPTIONS` in `tests/unit/sales-gate-contract.test.ts` (`25/25` passing) and a dedicated unit regression test in `tests/unit/stabilization-v1-0-regressions.test.ts`.
- **Sandbox Protection & Idempotency:** `fulfillRazorpayOrchestrationOrder` enforces `SANDBOX` production guard (`NODE_ENV === 'production'` & `RAZORPAY_SANDBOX_FULFILLMENT !== 'true'`) and checks existing `transactions` before inserting.
- **External Provider Status:** Live Razorpay sandbox checkout/webhook E2E remains **CONFIGURATION BLOCKED** (`OPS-03`) until deployed with sandbox credentials and an external callback URL.

---

## 5. Complete Disposition of All 21 Original Defects (`DEF-001` – `DEF-021`)

| Defect ID | Original Severity | Disposition | Root Cause & Correction / Evidence |
| :--- | :---: | :--- | :--- |
| **DEF-001** | **P0** | **PARTIALLY RESOLVED** | Wired `handleRazorpayCheckout` in `checkout-form.tsx`, gated new orders in `create-order/route.ts`, removed post-capture stranding gate in `lib/payments/m9/razorpay-fulfillment.ts`, and verified idempotency + prod `SANDBOX` guard in unit tests. **Live Razorpay sandbox E2E pending deploy (`OPS-03`)**. |
| **DEF-002** | **P1** | **VERIFIED RESOLVED** | Enforced `authorizeAristotleMode` in `app/api/chat/aristotle/route.ts` (`403` during active exam). Verified via regression test & independent QA audit. |
| **DEF-003** | **P1** | **PARTIALLY RESOLVED** | Fixed `unstable_cache` empty-cache poisoning in `lib/plans/public-plans.ts`, added `force-dynamic` to `platform-pricing/page.tsx`, and added `pricing-empty-state` in `pricing-display.tsx`. Live `/en/pricing` rendering **pending local Docker unpause or deploy with `sb_secret_` (`OPS-01`)**. |
| **DEF-004** | **P1** | **PARTIALLY RESOLVED** | Implemented `components/public/mobile-nav-drawer.tsx` (`<lg` drawer, Escape close) in `navbar.tsx`. Code-verified; **live `360px`/`390px` browser re-test blocked locally by paused Docker/Supabase**. |
| **DEF-005** | **P1** | **VERIFIED RESOLVED** | Fixed `crm_leads` → `education_leads`, fixed major-unit INR conversion (`Math.round(netRevenueMajor * 100)`), and added `Reports & BI` to `components/app-sidebar.tsx`. Verified via regression test. |
| **DEF-006** | **P1** | **VERIFIED RESOLVED** | Added `assignCourseAuthor` in `app/actions/admin/courses.ts` (tenant + active teacher/admin validation) and inline selector in `courses-table.tsx`. Verified via regression test. |
| **DEF-007** | **P1** | **VERIFIED RESOLVED** | Enforced `role === 'teacher' && course.author_id !== userId` in `app/actions/teacher/ai-presentation.ts`. Verified via regression test. |
| **DEF-008** | **P1** | **ACCEPTED LIMITATION** | `components/marketplace/cart-view.tsx` accurately reads `'Gateway Required for Paid Cart'` instead of `'Checkout (Coming Soon)'`. Multi-item marketplace paid checkout remains UI-gated in V1.0. |
| **DEF-009** | **P2** | **PARTIALLY RESOLVED** | Added `lp()` locale prefix to all links in `components/public/navbar.tsx`. `footer.tsx` and login `<Link>` still rely on middleware redirect. |
| **DEF-010** | **P2** | **PARTIALLY RESOLVED** | Moved desktop nav breakpoint to `lg` and added `truncate`/`min-w-0`/`shrink-0` in `navbar.tsx` to fix `/ta` `390px` overlap & `768px` crowding. Incomplete `ta`/`es` footer keys remain **DEFERRED**. |
| **DEF-011** | **P2** | **DEFERRED** | `app/api/invoices/[invoiceNumber]/route.ts` manual-only HTML invoices and legacy `user_roles` check remain deferred to `V1.0.x` billing backlog. |
| **DEF-012** | **P2** | **VERIFIED RESOLVED** | Added `paymentAuthLimiter.check(30, user.id)` and `.eq('tenant_id', tenantId)` on `lessons` in `app/api/student/offline-sync/route.ts`. Verified via unit & guard tests. |
| **DEF-013** | **P2** | **VERIFIED RESOLVED** | `/api/cron/onboarding-drip` resolved operationally on VPS via `OPS-04` (`scripts/run-onboarding-cron.sh`, live `status=200`). |
| **DEF-014** | **P2** | **DEFERRED** | Duplicate unreachable `/dashboard/teacher/revenue/page.tsx` left untouched to avoid unintended route-delete risk during stabilization. |
| **DEF-015** | **P2** | **ACCEPTED LIMITATION** | M18 Presentation Studio generates slides, visual cues, and narrator scripts with Web Speech rehearsal — **MP4 video rendering is not implemented in V1.0**. |
| **DEF-016** | **P3** | **DEFERRED** | `components/gamification/streak-calendar.tsx` synthetic 7-day dot derivation deferred to `V1.0.x`. |
| **DEF-017** | **P3** | **VERIFIED RESOLVED** | Updated `components/call-to-action.tsx` links to `/create-school` and `/contact` and replaced Lorem Ipsum copy. |
| **DEF-018** | **P3** | **DEFERRED** | Unused `components/public/video-player-mock.tsx` deferred for cleanup. |
| **DEF-019** | **P3** | **DEFERRED** | Homepage feature card #2 missing description and 4 identical `"Compare all plans"` link labels deferred to `V1.0.x` copy pass. |
| **DEF-020** | **P3** | **PARTIALLY RESOLVED** | Fixed nested `<button>` inside `<a>` on `app/[locale]/offline/page.tsx`. `/en/courses` `<select>` `aria-label`s remain **DEFERRED**. |
| **DEF-021** | **P3** | **DEFERRED** | English-only AI prompts in Academy Manager/Marketing/BI and `/dashboard/student/ai-assistant` MCP card UX deferred to `V1.1.x`. |

---

## 6. Reconciled Feature-Group Assessment (All 25 Groups: `F-001` – `F-025`)

Summary tally (reconciled to exact total = **25**):

| Classification | Original Audit | Post-Stabilization | Feature IDs |
| :--- | :---: | :---: | :--- |
| **WORKING** | 9 | **11** | `F-002`, `F-005`, `F-007`, `F-008`, `F-009`, `F-010`, `F-011`, `F-012`, `F-015`, `F-021`, `F-023` |
| **PARTIALLY WORKING** | 11 | **13** | `F-001`, `F-003`, `F-004`, `F-006`, `F-013`, `F-014`, `F-016`, `F-017`, `F-018`, `F-019`, `F-020`, `F-024`, `F-025` |
| **BROKEN** | 3 | **0** | *(None — `F-003`, `F-012`, `F-017` fixed)* |
| **UI ONLY** | 1 | **0** | *(None — `F-004` reclassified)* |
| **NOT TESTED** | 1 | **1** | `F-022` |
| **Total** | **25** | **25** | **100% reconciled** |

Per-feature gap classification for all **13 `PARTIALLY WORKING`** groups:

| Feature ID | Feature Name | Status | Remaining Gap & Classification |
| :--- | :--- | :---: | :--- |
| **F-001** | Platform & Tenant Landing / Custom Pages | **PARTIALLY WORKING** | **Deferred functionality + Insufficient testing:** `footer.tsx` locale links & homepage card copy (`DEF-009`/`DEF-010`/`DEF-019`) deferred; mobile drawer (`DEF-004`) pending live browser re-test. |
| **F-003** | Public Pricing & Platform Pricing | **PARTIALLY WORKING** | **Insufficient testing + Missing configuration:** `unstable_cache` & `force-dynamic` fixed; live `/en/pricing` verification blocked locally by paused Docker / on prod by `OPS-01` (`sb_secret_`). |
| **F-004** | Marketplace Cart & Checkout | **PARTIALLY WORKING** | **Accepted product limitation:** Multi-item paid cart displays accurate `'Gateway Required for Paid Cart'` notice (`DEF-008`) in V1.0. |
| **F-006** | Auth, SSO, OAuth2 Consent & MCP Tokens | **PARTIALLY WORKING** | **Missing configuration:** Production rebuild/deploy with `sb_publishable_` + `sb_secret_` (`OPS-01`) pending before disabling legacy JWT keys. |
| **F-013** | AI Academy Manager & Starter Course | **PARTIALLY WORKING** | **Deferred functionality + Insufficient testing:** English-only AI prompts deferred (`DEF-021`); live authenticated E2E blocked by paused local Docker. |
| **F-014** | People, CRM, Onboarding Drip & Placements | **PARTIALLY WORKING** | **Missing configuration + Insufficient testing:** `assignCourseAuthor` (`DEF-006`) & `OPS-04` cron verified; live Resend signed webhook (`OPS-02`) & browser E2E pending. |
| **F-016** | Products, Referrals & Marketing Studio | **PARTIALLY WORKING** | **Missing configuration + Deferred functionality:** Resend signed webhook (`OPS-02`) pending; English-only marketing AI prompts deferred (`DEF-021`). |
| **F-017** | Monetization, Checkout, Razorpay, Invoices & Payouts | **PARTIALLY WORKING** | **Missing configuration + Deferred functionality:** Razorpay order/fulfillment unit-verified; live Razorpay sandbox E2E is `CONFIGURATION BLOCKED` (`OPS-03`), manual HTML invoices deferred (`DEF-011`). |
| **F-018** | Website Builder, Appearance, Assets & Enterprise | **PARTIALLY WORKING** | **Missing configuration:** Cloudflare custom-domain integration uses mock adapter fallback when Cloudflare credentials are not configured. |
| **F-019** | Teacher Courses, Modules, Lessons & AI Curriculum | **PARTIALLY WORKING** | **Missing configuration + Insufficient testing:** Cloudflare Stream uses mock fallback without CF credentials; live browser E2E blocked by paused local Docker. |
| **F-020** | AI Presentation & Video Script Studio (M18) | **PARTIALLY WORKING** | **Accepted product limitation:** `DEF-007` ownership check fixed; MP4 rendering is not implemented in V1.0 (`DEF-015`). |
| **F-024** | Aristotle AI Tutor & AI Voice Tutor (M17) | **PARTIALLY WORKING** | **Insufficient testing:** `DEF-002` exam-lock fixed & unit-tested; live authenticated AI/voice browser E2E blocked by paused local Docker. |
| **F-025** | Adaptive Learning, Career, Gamification & Community | **PARTIALLY WORKING** | **Deferred functionality:** Synthetic 7-day `streak-calendar.tsx` dot derivation (`DEF-016`) deferred to `V1.0.x`. |

---

## 7. Remaining Operational Blockers (`OPS-01` – `OPS-08`) & Testing Limitations
- **Local Testing Limitation:** Docker Desktop is manually paused on the host macOS machine, preventing `supabase start` and authenticated Playwright browser verification against isolated local data.
- **`OPS-01` (P0):** Rebuild & deploy VPS with `sb_publishable_` + `sb_secret_` before disabling Supabase legacy JWT keys.
- **`OPS-02` (P0):** Confirm genuine `200 OK` signed test event in Resend Dashboard → Webhooks.
- **`OPS-03` (P0):** Execute end-to-end Razorpay sandbox checkout in isolated test academy after deploy.
- **`OPS-05` (P1):** Complete pilot academy UAT walkthrough.
- **`OPS-06`–`OPS-08` (P2/P3):** VPS Node 22 upgrade, `npm run verify:cloud` (`SUPABASE_ACCESS_TOKEN`), and root `scripts/setup-vps-nginx.sh` execution.

---

## 8. Deployment & Rollback Instructions (Pending Founder Approval)
- **Deploy:**
  1. Merge `stabilization/v1.0.1-defect-remediation` → `main` and push.
  2. Ensure `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY=sb_publishable_...` and `SUPABASE_SERVICE_ROLE_KEY=sb_secret_...` are set in `/home/hottn/htdocs/hottn.com/.env.local`.
  3. `rsync` to VPS and run `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=$(git rev-parse HEAD) npm run build && (pm2 delete hottn-lms || true) && pm2 start ecosystem.config.cjs && pm2 save`.
- **Rollback:**
  1. `git checkout 8755de590deacd7429b09c013e15c554beeaeadf` (or `fc66b035`), `rsync` to VPS, rebuild with `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=<prev-sha>`, and restart PM2.
