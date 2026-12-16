# HOTTN V1.0 — Functional, Security, Performance & Integration Audit Report

**Audit Date:** 2026-12-16  
**Target:** `https://hottn.com/` (`8755de590deacd7429b09c013e15c554beeaeadf`) & local repository (`a6e20273`)  
**Policy:** Strictly read-only discovery & testing. No source edits, no production mutations.

---

## 1. Live Browser QA Summary (Subagent B)
- **Routes Inspected in Real Chrome:** `/en`, `/en/courses`, `/en/pricing`, `/en/platform-pricing`, `/en/auth/login`, `/en/offline`, `/ta`, `/es`.
- **Console & HTTP Errors:** `0` console errors/warnings and `0` 4xx/5xx responses across all 8 routes (`/brand/logo-mark.svg` and `/favicon.ico` returned `200`).
- **Confirmed Functional Defects:**
  1. **P1 — Empty Pricing Pages (`/en/pricing` & `/en/platform-pricing`):** Neither page renders any pricing plan cards between `Monthly` / `Yearly SAVE 17%` and `Compare all features`; the comparison table shows only the `Feature` label column with zero plan columns or prices.
  2. **P2 — Locale-Dropping Links & `307` Redirect Churn:** Header, footer, and login `<Link>` targets omit locale prefixes (`/courses`, `/features`, `/platform-pricing`, `/creators`, `/cart`, `/create-school`, `/auth/forgot-password`, `/auth/sign-up`). Clicking `Cursos` on `/es` navigated to `/en/courses`, dropping Spanish, and every page load triggers ~16+ `307` prefetch redirects.
  3. **P1 — Missing Mobile Nav Below `768px`:** Primary nav links disappear at `390px` and `360px` with no hamburger/drawer menu.
  4. **Working Controls Verified:** `/en` language selector (`EN` → `English`, `Español`, `தமிழ்`), `/en/courses` Search (`?search=Spanish`), Sort, and `Filters` toggle, `/en/auth/login` HTML5 `required` validation + `Show password` button.

---

## 2. Security & Permissions Findings (Subagent E)
- **Verified Controls:**
  - `getApiAuthContext` (`lib/supabase/api-auth.ts`) supports cookie and Bearer JWT verification (`authClient.auth.getUser(token)`).
  - `/platform/*` enforces `isSuperAdmin()` (`app/[locale]/platform/layout.tsx:124-132`).
  - `app/api/aristotle/tutor/route.ts:71-89` enforces `authorizeAristotleMode` (exam-lock + secret pattern filter).
  - `414` unit/guard test files exist (`phantom-column-guard`, `unbounded-read-guard`, `use-server-exports-guard`, `postgrest-tenant-isolation-direct`, `marketplace-cross-tenant-rls`).
- **Confirmed Security Gaps:**
  1. **P1 (`SEC-01`) Exam-Lock & Secret-Filter Missing on `/api/chat/aristotle`:** `app/api/chat/aristotle/route.ts` does not call `authorizeAristotleMode` or block `/exams/<id>` routes, unlike `/api/aristotle/tutor/route.ts`.
  2. **P1 (`SEC-02`) Missing Teacher Course-Ownership Check in `ai-presentation.ts`:** `app/actions/teacher/ai-presentation.ts:141-225` verifies `tenant_id` on `courses` via `createAdminClient()`, but does not verify `author_id === userId` when `role === 'teacher'`.
  3. **P1 (`SEC-03`) Legacy Key Still Baked in Live Frontend Bundle:** Live chunk `/_next/static/chunks/2_x_otltewrrw.js` still contains the legacy `eyJ...` anon key (rebuild pending after `sb_publishable_` / `sb_secret_` migration).
  4. **P2 (`SEC-04`) Legacy `user_roles` Check Without `tenant_id` in Invoices:** `app/api/invoices/[invoiceNumber]/route.ts:48-53` queries `user_roles` without `tenant_id` instead of `tenant_users`.
  5. **P2 (`SEC-05`) Missing Rate Limiter & Direct Tenant Filter on `offline-sync`:** `app/api/student/offline-sync/route.ts` has no rate limiter and filters `lessons` via enrollment rather than `.eq('tenant_id', tenantId)`.

---

## 3. Commercial & Integration Findings (Subagent I)
- **P0 (`INT-01`) Razorpay -> Enrollment Unwired:** `app/api/payments/razorpay/create-order`, `verify`, and `webhook/razorpay` call `m9_transition_payment_order` (`20261207000000_m9_payment_orchestration_and_ledger.sql:144-245`), which only updates `payment_orchestration_orders` and `payment_ledger_entries` — **it never creates `enrollments`, `entitlements`, or `transactions`**, and no frontend checkout UI calls `razorpay/create-order`.
- **P1 (`INT-02`) Paid Marketplace Checkout Disabled:** `components/marketplace/cart-view.tsx:351-376` renders disabled `'Checkout (Coming Soon)'` in production.
- **P2 (`INT-03`) Invoice Coverage Gap:** `app/api/invoices/[invoiceNumber]/route.ts` only serves `text/html` for manual `payment_requests` (not PDF, and not Stripe/Razorpay/Solana transactions).
- **P2 (`INT-04`) `vercel.json` Missing Onboarding Cron:** `/api/cron/onboarding-drip` is omitted from `vercel.json` (mitigated on VPS via `OPS-04` `scripts/run-onboarding-cron.sh`).
- **Configuration Blocked:** Live Resend signed webhook (`200 OK` test event) and Razorpay sandbox checkout walkthrough remain pending founder execution.

---

## 4. Performance & Reliability (Subagent G)
- **Lighthouse Snapshot (`/en`):** `5761.69ms` desktop / `3328.35ms` mobile run time; Accessibility/Best Practices/SEO/Agentic Browsing scored **100** (36/36 passed).
- **Primary Bottleneck Observed:** ~16+ `307` redirects per page load caused by unprefixed Next.js `<Link>` prefetches hitting locale middleware.
- **Test Limitation:** `performance_start_trace` timed out after 60s and `evaluate_script` was blocked by tool policy, so exact browser LCP/CLS/heap numbers were not captured.
