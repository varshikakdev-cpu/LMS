# HOTTN V1.0 — Consolidated Product Audit Report

**Audit Date:** 2026-12-16  
**Production Target:** `https://hottn.com/` (`8755de590deacd7429b09c013e15c554beeaeadf`)  
**Repository Baseline:** `main` (`a6e20273`) — Feature Freeze Active (M1–M24 Complete, No M25)  
**Audit Scope:** Multi-agent repository discovery, static security/integration trace, and live read-only Chrome browser QA across `360px`, `390px`, `768px`, `1024px`, and `1440px`.

---

## 1. Executive Summary & Coverage Metrics

| Metric | Count / Value |
| :--- | :---: |
| **Total Discovered Feature Groups** | **25** (`F-001` – `F-025`, spanning 170 pages, 169 APIs, 81 action modules) |
| **Total Evaluated Features** | **24 / 25** (**96.0%** coverage via code + unit + live browser inspection) |
| **WORKING** | **9** |
| **PARTIALLY WORKING** | **11** |
| **BROKEN** | **3** (`F-003` Pricing Pages, `F-012` Admin Reports/BI, `F-017` Razorpay Checkout/Enrollment) |
| **UI ONLY** | **1** (`F-004` Marketplace Paid Cart `'Checkout (Coming Soon)'`) |
| **MOCK / PLACEHOLDER** | **0** whole modules (isolated mock UI/adapters flagged inside `F-001`, `F-018`, `F-019`, `F-025`) |
| **CONFIGURATION BLOCKED** | **0** whole modules (Resend signed webhook `200`, Razorpay keys, and `sb_publishable_` rebuild remain pending) |
| **NOT TESTED** | **1** (`F-022` unreachable duplicate `/dashboard/teacher/revenue`) |

### Confirmed Defects by Severity
- **P0 (Critical):** **1** (`DEF-001` Razorpay checkout & enrollment unwired end-to-end)
- **P1 (Major):** **7** (`DEF-002` `/api/chat/aristotle` missing exam lock; `DEF-003` empty `/en/pricing` & `/en/platform-pricing`; `DEF-004` missing mobile navbar `<768px`; `DEF-005` `/dashboard/admin/reports` unreachable + `crm_leads` typo + 100x revenue bug; `DEF-006` no teacher assignment on admin-created courses; `DEF-007` missing teacher `author_id` check in `ai-presentation.ts`; `DEF-008` marketplace paid checkout disabled)
- **P2 (Moderate):** **7** (`DEF-009` locale-dropping links & `307` prefetch churn; `DEF-010` `/ta` `390px` header overlap & incomplete `ta`/`es` footer translations; `DEF-011` manual-only HTML invoices + legacy `user_roles` check; `DEF-012` `offline-sync` rate limit & direct tenant filter; `DEF-013` onboarding cron missing from `vercel.json`; `DEF-014` duplicate `/dashboard/teacher/revenue`; `DEF-015` M18 Video Studio generates slides/scripts only, no MP4)
- **P3 (Minor):** **6** (`DEF-016` simulated `streak-calendar`; `DEF-017` `"Book Demo"` → `/`; `DEF-018` unused `video-player-mock.tsx`; `DEF-019` missing card #2 description + 4 identical `"Compare all plans"` links; `DEF-020` accessibility `<select>` labels & nested `<button>` on `/en/offline`; `DEF-021` English-only AI prompts in Academy Manager/Marketing/BI + `/ai-assistant` MCP card confusion)

---

## 2. Master Feature-by-Feature Matrix

| Feature ID | Module | Feature | User Role | Expected Behavior | Actual Behavior | Test Method | Status | Severity | Evidence | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **F-001** | Public | Landing & Custom Pages | Public | Localized landing pages & working CTAs | Renders cleanly (`0` console errors), but card #2 lacks body text & `"Book Demo"` links to `/` | Browser + Code | **PARTIALLY WORKING** | **P3** | `hottn.com/en`, `call-to-action.tsx:15` | Add card #2 copy; point CTA to `/contact` |
| **F-002** | Public | Course & Product Catalog | Public, Student | Searchable/filterable catalog | Search/sort/filter UI works; prod shows `0 of 0 approved courses`; `<select>` lacks `<label>` | Browser | **WORKING** | **P3** | `hottn.com/en/courses` | Seed demo courses; add `aria-label` to filters |
| **F-003** | Public | Pricing & Platform Pricing | Public, Admin | Monthly/Yearly plan cards & comparison | Zero plan cards render; table shows only feature names with no columns/prices | Browser | **BROKEN** | **P1** | `hottn.com/en/pricing`, `/en/platform-pricing` | Seed/publish active plans for default tenant & platform |
| **F-004** | Public | Marketplace Cart & Checkout | Public, Student | Paid & free marketplace checkout | Paid items disabled (`'Checkout (Coming Soon)'`) unless simulator allowed | Code | **UI ONLY** | **P1** | `components/marketplace/cart-view.tsx:351-376` | Wire live payment provider to marketplace cart |
| **F-005** | Public | Challenges, Groups, Verify, Delete | Public, All | Public join, verify cert, delete account | Server routes & UI complete | Code | **WORKING** | — | `verify/[code]`, `reto/[token]` | Run authenticated E2E in staging |
| **F-006** | Auth | Auth, SSO, OAuth2, MCP | All | Secure login/SSO with `sb_publishable_` | Login works; live JS chunk still uses legacy `eyJ...` key; `/ta`/`es` links drop locale | Browser + Code | **PARTIALLY WORKING** | **P1** | `/_next/static/chunks/2_x_otltewrrw.js` | Rebuild with `sb_publishable_` + `sb_secret_`; use locale `Link` |
| **F-007** | Onboarding | School Creation & Join | Public, Admin, Student | Create/join school in local currency | `create_school` RPC & `/join-school` complete | Code | **WORKING** | — | `create-school-flow.tsx` | Keep; verify in pilot UAT |
| **F-008** | Super Admin | Tenants & Impersonation | Super Admin | Manage & impersonate tenants | Audited impersonation & tenant CRUD complete | Code | **WORKING** | — | `platform/tenants/*`, `impersonate.ts` | None |
| **F-009** | Super Admin | Platform Billing & Plans | Super Admin | Manage SaaS plans, revenue, payouts | Complete | Code | **WORKING** | — | `platform/billing*`, `plans` | None |
| **F-010** | Super Admin | Marketplace, Support, Webhooks | Super Admin | Moderate marketplace, support, webhooks | Complete | Code | **WORKING** | — | `platform/marketplace`, `support` | None |
| **F-011** | Admin | Admin Overview & Analytics | Admin | Tiered KPIs, charts, CSV export | Complete & plan-gated | Code | **WORKING** | — | `dashboard/admin/analytics/page.tsx` | None |
| **F-012** | Admin | Admin Reports & Education BI | Admin | Reachable BI with accurate funnel & revenue | Unreachable from sidebar; queries `crm_leads` (`0`); divides major INR by `100` | Code | **BROKEN** | **P1** | `reports/page.tsx:60,125`, `bi-executive-panel.tsx:38` | Link in sidebar; use `education_leads`; remove `/100` |
| **F-013** | Admin | AI Academy Manager | Admin | Generate draft course & assign teacher | Generates draft course/product, but hardcodes `author_id` to Admin with no teacher-assign UI | Code | **PARTIALLY WORKING** | **P1** | `academy-manager.ts:230`, `admin/courses.ts` | Add admin course teacher-assignment action/UI |
| **F-014** | Admin | People, CRM, Drip, Placements | Admin | CRM pipeline, 15-min drip, placements | CRM & `OPS-04` cron (`status=200`) work; Resend signed webhook `200` test pending | Code + Live | **PARTIALLY WORKING** | **P2** | `crm.ts`, `run-onboarding-cron.sh` | Complete Resend `200 OK` test event |
| **F-015** | Admin | Community & Meetings | Admin, Teacher, Student | Spaces, moderation, meetings | Complete | Code | **WORKING** | — | `community/*`, `meetings` | None |
| **F-016** | Admin | Products, Referrals, Marketing | Admin | Products, affiliates, consented campaigns | Complete; Resend delivery tracking pending `200` event | Code | **PARTIALLY WORKING** | **P2** | `campaign-delivery.ts`, `marketing-ai.ts` | Complete `OPS-02`; add `locale` support |
| **F-017** | Admin | Razorpay, Checkout & Invoices | Admin, Student | End-to-end INR checkout, enrollment, PDF invoice | Manual works; Razorpay has no checkout UI & never creates `transactions`/`enrollments`; invoices are manual HTML only | Code | **BROKEN** | **P0** | `m9_transition_payment_order`, `invoices/[invoiceNumber]/route.ts` | Wire Razorpay UI + enrollment/transaction bridge |
| **F-018** | Admin | Website, Appearance, Enterprise | Admin | Builder, themes, departments, domains | Works; Cloudflare for SaaS falls back to `MockCloudflareSaasClient` when unconfigured | Code | **PARTIALLY WORKING** | **P2** | `lib/domains/cloudflare-adapter.ts:149-272` | Document optional CF setup |
| **F-019** | Teacher | Courses, Lessons & Video | Teacher, Admin | Author & upload course videos | Works; Cloudflare Stream falls back to `external_mock` when unconfigured | Code | **PARTIALLY WORKING** | **P2** | `lib/video/cloudflare-stream.ts:62` | Document optional CF Stream setup |
| **F-020** | Teacher | AI Presentation Studio (M18) | Teacher, Admin | Generate slides/scripts for own course | Generates slides & scripts (no MP4); missing teacher `author_id` check on save | Code | **PARTIALLY WORKING** | **P1** | `ai-presentation.ts:141-225` | Enforce `author_id === userId` for teachers |
| **F-021** | Teacher | Exams, Exercises, Grading, Certs | Teacher, Admin | Create/grade assessments & issue certs | Complete | Code | **WORKING** | — | `exams/*`, `exercises/*`, `certificates/*` | None |
| **F-022** | Teacher | Duplicate Teacher Revenue | Admin | Unreachable duplicate route | `0` links; redirects teachers away | Code | **NOT TESTED** | **P2** | `dashboard/teacher/revenue/page.tsx` | Remove duplicate route |
| **F-023** | Student | Courses, Notes, Offline (M16) | Student | Learn, take notes, sync offline progress | Works; `/api/student/offline-sync` lacks rate limit & direct `.eq('tenant_id')` on lessons; `/offline` nests `<button>` in `<a>` | Code + Browser | **PARTIALLY WORKING** | **P2** | `offline-sync/route.ts`, `hottn.com/en/offline` | Add rate limit + tenant filter; fix HTML nesting |
| **F-024** | Student | Aristotle AI & Voice (M17) | Student | Course-grounded text/voice tutor with exam lock | `/api/aristotle/tutor` works; legacy `/api/chat/aristotle` lacks exam-lock; `/ai-assistant` is MCP card | Code | **PARTIALLY WORKING** | **P1** | `chat/aristotle/route.ts`, `ai-assistant/page.tsx` | Enforce exam lock on `/api/chat/aristotle` |
| **F-025** | Student | Adaptive, Career, Gamification | Student | Study plan, career portfolio, streaks | Adaptive & Career work; `streak-calendar` simulates 7-day dots | Code | **PARTIALLY WORKING** | **P3** | `streak-calendar.tsx:21-24` | Query real activity dates for streak calendar |

---

## 3. Product Quality Assessment (Scores out of 10)

*Scoring Method:* Weighted by verified code completeness, security/guard test pass rate (`414` unit files), and live browser/workflow execution. Untested authenticated flows are penalized rather than assumed working.

| Dimension | Score | Evidence Basis |
| :--- | :---: | :--- |
| **Functional Completeness** | **7.5 / 10** | Rich 170-page LMS/AI/CRM suite, but `/pricing` empty on prod, Razorpay unwired, `/reports` buggy. |
| **Business Workflow Completeness** | **6.5 / 10** | Manual launch works; INR Razorpay checkout & Admin→Teacher course assignment are broken. |
| **UI/UX Quality** | **6.5 / 10** | Clean desktop design & 0 console errors, but no mobile nav `<768px`, `/ta` header overlap, locale drops. |
| **AI Effectiveness** | **8.0 / 10** | Strong BYOK & Aristotle grounding; M18 is slides/scripts only; `/api/chat/aristotle` lacks exam lock. |
| **Security** | **7.5 / 10** | Strong tenant/RLS guards, but live bundle still has legacy key, `/api/chat/aristotle` exam lock & `ai-presentation` author check missing. |
| **Performance** | **7.0 / 10** | HTTP/2 + Brotli `br`, 0.27s–0.46s warm TTFB, but ~16+ `307` prefetch redirects per page load. |
| **Mobile Usability** | **5.5 / 10** | Responsive cards/tables, but no mobile nav drawer `<768px` and `/ta` `390px` cart/brand overlap. |
| **Commercial Readiness** | **5.0 / 10** | Manual payment works; Razorpay unwired, `/en/pricing` renders 0 cards, marketplace paid checkout disabled. |
| **Maintainability** | **8.5 / 10** | Clean Next.js/TS architecture, 414 unit/guard tests, strict build-meta & cron wrapper. |
| **Customer Onboarding** | **6.5 / 10** | `create_school` & `OPS-04` cron work; empty `/en/courses` & `/en/pricing` hurt first-time conversion. |

---

## 4. Test Limitations
- **Unauthenticated Live Browser Only:** Production Chrome QA covered public/localized/auth/offline routes without modifying customer data or executing real payments.
- **Performance Trace Limitation:** `performance_start_trace` timed out after 60s and `evaluate_script` was policy-blocked; Lighthouse snapshot & `curl` timings were used instead.
- **Pilot Customer UAT:** Real paying-customer UAT has not yet been executed (`OPS-05`).
- **Live BYOK AI Latency:** Not measured live in this read-only audit (no live school AI key exercised).

---

## 5. Prioritized Recommended Maintenance Backlog (`V1.0.x` — Founder Approval Required)
1. **P0:** Wire Razorpay frontend checkout + `transactions`/`enrollments` creation in `m9_transition_payment_order` / `webhook/razorpay`.
2. **P1:** Rebuild & deploy `hottn.com` with `sb_publishable_` + `sb_secret_` before disabling Supabase legacy keys.
3. **P1:** Seed/fix `/en/pricing` & `/en/platform-pricing` plan cards on production.
4. **P1:** Fix `/dashboard/admin/reports` (sidebar link, `education_leads` table, remove `/100` major-unit division).
5. **P1:** Add `authorizeAristotleMode` exam-lock to `/api/chat/aristotle/route.ts` and teacher `author_id` check to `ai-presentation.ts`.
6. **P1:** Add mobile hamburger/drawer nav `<768px` and admin→teacher course assignment UI.
7. **P2/P3:** Use locale-aware `Link` (stop `307` churn & `/es`→`/en` drops), fix `/ta` `390px` header overlap, complete `ta`/`es` footer translations, add `offline-sync` rate limit, fix `/en/offline` nested `<button>`, and remove duplicate `/teacher/revenue`.
