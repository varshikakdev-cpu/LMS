# HOTTN V1.0 — Complete Feature Inventory

**Audit Date:** 2026-12-16  
**Baseline:** `main` (`a6e20273`), live production `https://hottn.com/` (`8755de590deacd7429b09c013e15c554beeaeadf`)  
**Repository Scale:** **170** App Router `page.tsx` routes | **169** API routes | **81** server-action modules | **414** unit test files

---

## 1. Feature Inventory Matrix

| Feature ID | Module | Feature Name | Location (Route / Key Files) | Supported Roles | Frontend | Backend | Dependencies | Expected Behavior | Audit Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F-001** | Public | Platform & Tenant Landing / Custom Pages | `app/[locale]/(public)/page.tsx`, `/about`, `/features`, `/creators`, `/contact`, `/p/[slug]` | Public | Yes | Yes | Supabase, `next-intl` | Render branded platform/school pages with localized copy | **PARTIALLY WORKING** |
| **F-002** | Public | Public Course & Product Catalog | `app/[locale]/(public)/courses/*`, `/products/*` | Public, Student | Yes | Yes | Supabase | Browse, search, filter published courses & products | **WORKING** (empty on prod) |
| **F-003** | Public | Public Pricing & Platform Pricing | `app/[locale]/(public)/pricing`, `/platform-pricing` | Public, Admin | Yes | Yes | `platform_plans` / plans DB | Display Monthly/Yearly plan cards & feature comparison | **BROKEN** (0 cards on prod) |
| **F-004** | Public | Marketplace Cart & Checkout | `app/[locale]/(public)/cart`, `/checkout/*`, `app/api/marketplace/*` | Public, Student | Yes | Partial | Payment gateway | Add items & complete paid/free checkout | **UI ONLY** (paid disabled) |
| **F-005** | Public | Public Challenges, Groups, Cert Verify, Account Delete | `app/[locale]/(public)/reto/[token]`, `/grupo/[token]`, `/verify/[code]`, `/delete-account` | Public, All | Yes | Yes | Supabase | Join challenges/groups, verify certs, delete account | **WORKING** (code-verified) |
| **F-006** | Auth | Auth, SSO, OAuth2 Consent & MCP Tokens | `app/[locale]/auth/*`, `/oauth/consent`, `app/api/auth/*`, `app/api/sso/*`, `app/api/oauth/*`, `app/api/mcp/*` | All | Yes | Yes | Supabase Auth | Sign up, login, password reset, SSO, OAuth2, MCP | **PARTIALLY WORKING** (legacy key in JS) |
| **F-007** | Onboarding | School Creation, Join & Onboarding | `app/[locale]/create-school`, `/join-school`, `/onboarding` | Public, Admin, Student | Yes | Yes | `create_school` RPC | Create tenant school, join via invite/code, onboard | **WORKING** (code-verified) |
| **F-008** | Super Admin | Tenants, Impersonation & Create on Behalf | `app/[locale]/platform/page.tsx`, `/tenants/*`, `app/actions/platform/*` | Super Admin | Yes | Yes | `isSuperAdmin()`, DB | Manage tenants, impersonate with audit log | **WORKING** (code-verified) |
| **F-009** | Super Admin | Platform Billing, Health, Revenue, Payouts, Plans | `app/[locale]/platform/billing`, `/billing-health`, `/revenue`, `/payouts`, `/bank-accounts`, `/plans` | Super Admin | Yes | Yes | Supabase, Payment rails | Manage SaaS plans, platform revenue, payouts | **WORKING** (code-verified) |
| **F-010** | Super Admin | Marketplace Moderation, Referrals, Support, Webhooks | `app/[locale]/platform/marketplace`, `/referrals`, `/support`, `/webhooks`, `/profile`, `/settings` | Super Admin | Yes | Yes | Supabase | Moderate marketplace, resolve tickets, inspect webhooks | **WORKING** (code-verified) |
| **F-011** | Admin | Admin Overview & Tiered Analytics | `app/[locale]/dashboard/admin/page.tsx`, `/analytics` | Admin | Yes | Yes | `getAnalyticsTier()` | View KPIs, revenue, user growth, CSV export | **WORKING** (code-verified) |
| **F-012** | Admin | Admin Reports & Education BI (M19) | `app/[locale]/dashboard/admin/reports/page.tsx`, `app/actions/admin/business-intelligence.ts` | Admin | Yes | Yes (Buggy) | `education_leads`, `transactions`, AI | View funnel, retention, BI briefing | **BROKEN** (unreachable + 2 bugs) |
| **F-013** | Admin | AI Academy Manager & Starter Course | `app/[locale]/dashboard/admin/academy`, `/courses/new`, `app/actions/admin/academy-manager.ts` | Admin | Yes | Yes | `createTenantAi`, DB | Generate draft course/lessons/product with approval | **PARTIALLY WORKING** (no teacher assign) |
| **F-014** | Admin | People, CRM, Onboarding Drip & Placements | `app/[locale]/dashboard/admin/users/*`, `/crm`, `/onboarding`, `/placements`, `/api/cron/onboarding-drip` | Admin | Yes | Yes | `education_leads`, Resend, Cron | Manage users, CRM pipeline, onboarding drip, placements | **PARTIALLY WORKING** (Resend test pending) |
| **F-015** | Admin | Community, Moderation & Online Meetings | `app/[locale]/dashboard/admin/community/*`, `/meetings`, `/dashboard/meetings/[meetingId]` | Admin, Teacher, Student | Yes | Yes | Supabase | Moderate community posts & host meetings | **WORKING** (code-verified) |
| **F-016** | Admin | Products, Referrals & Marketing Studio | `app/[locale]/dashboard/admin/products/*`, `/referrals`, `/marketing`, `campaign-delivery.ts` | Admin | Yes | Yes | Resend, `createTenantAi` | Manage products, affiliates, consented campaigns | **PARTIALLY WORKING** (Resend webhook pending) |
| **F-017** | Admin | Monetization, Checkout, Razorpay, Invoices & Payouts | `app/[locale]/dashboard/admin/monetization`, `/plans/*`, `/payment-requests/*`, `/invoices`, `app/api/payments/*` | Admin, Student | Yes | Partial | Razorpay, Stripe, Manual, Solana | Accept payments, generate invoices, enroll students | **BROKEN** (Razorpay unwired; HTML-only invoice) |
| **F-018** | Admin | Website Builder, Appearance, Assets & Enterprise | `app/[locale]/dashboard/admin/landing-page/*`, `/appearance`, `/assets`, `/enterprise`, `/settings/*`, `/api-tokens`, `/ai-usage` | Admin | Yes | Yes (Mock CF) | Cloudflare (optional) | Build landing pages, theme, departments, SIEM, domains | **PARTIALLY WORKING** (CF mock fallback) |
| **F-019** | Teacher | Teacher Courses, Modules, Lessons & AI Curriculum | `app/[locale]/dashboard/teacher/*`, `app/actions/teacher/courses.ts`, `modules.ts`, `lessons.ts`, `ai-curriculum.ts` | Teacher, Admin | Yes | Yes | `createTenantAi`, Cloudflare Stream | Author courses, modules, lessons, video uploads | **PARTIALLY WORKING** (CF mock fallback) |
| **F-020** | Teacher | AI Presentation & Video Script Studio (M18) | `components/teacher/course-architect/presentation-studio-panel.tsx`, `app/actions/teacher/ai-presentation.ts` | Teacher, Admin | Yes | Yes | `createTenantAi`, Web Speech | Generate slide decks & narrator scripts (no MP4 render) | **PARTIALLY WORKING** (missing author check) |
| **F-021** | Teacher | Exams, Interactive Exercises, AI Evals & Certificates | `app/[locale]/dashboard/teacher/courses/[courseId]/exams/*`, `/exercises/*`, `/certificates/*`, `/analytics` | Teacher, Admin | Yes | Yes | `createTenantAi`, DB | Create/grade exams & exercises, issue certificates | **WORKING** (code-verified) |
| **F-022** | Teacher | Duplicate Teacher Revenue Route | `app/[locale]/dashboard/teacher/revenue/page.tsx` | Admin (redirects Teacher) | Yes | Yes | `revenue.ts` | Unreachable duplicate of `/dashboard/admin/revenue` | **NOT TESTED** (unreachable duplicate) |
| **F-023** | Student | Student Courses, Video, Notes & Offline Learning (M16) | `app/[locale]/dashboard/student/courses/*`, `/notes`, `/offline`, `app/api/student/offline-sync/route.ts` | Student | Yes | Yes | `localStorage`, SW, DB | Watch lessons, take notes, save offline & sync progress | **PARTIALLY WORKING** (no rate limit on sync) |
| **F-024** | Student | Aristotle AI Tutor & AI Voice Tutor (M17) | `components/aristotle/*`, `app/api/aristotle/tutor/route.ts`, `app/api/chat/aristotle/route.ts` | Student | Yes | Yes | `createTenantAi`, Web Speech | Course-grounded multilingual AI tutoring with exam lock | **PARTIALLY WORKING** (`/api/chat/aristotle` lacks exam lock) |
| **F-025** | Student | Adaptive Learning, Career, Gamification & Community | `app/[locale]/dashboard/student/progress`, `/career`, `/store`, `/challenges`, `/certificates`, `/community` | Student | Yes | Yes | DB | Study plan, career portfolio, streak/XP, community | **PARTIALLY WORKING** (streak calendar simulated) |

---

## 2. Unreachable, Duplicate, Mock & Placeholder Artifacts Found

1. **Unreachable Route:** `app/[locale]/dashboard/admin/reports/page.tsx` — `0` navigation links or references in `app/` or `components/`.
2. **Duplicate + Unreachable Route:** `app/[locale]/dashboard/teacher/revenue/page.tsx` — `0` references; redirects teachers to `/dashboard/teacher` and duplicates `/dashboard/admin/revenue`.
3. **Unused Mock Component:** `components/public/video-player-mock.tsx:3-34` — hardcoded demo video player, unreferenced.
4. **Simulated Gamification UI:** `components/gamification/streak-calendar.tsx:21-24` — derives 7-day streak dots synthetically from `last_activity` & `current_streak` instead of querying real activity history.
5. **Disabled Production Checkout:** `components/marketplace/cart-view.tsx:351-376` — paid marketplace items show disabled `'Checkout (Coming Soon)'` unless `isSimulatorAllowed` is true.
6. **Placeholder CTA Link:** `components/call-to-action.tsx:15` — `"Book Demo"` links to `/` instead of `/contact` or a booking route.
7. **Unreferenced Payment Spikes:** `lib/payments/spike/lemonsqueezy-provider.ts:45-140`, `lib/payments/spike/solana-provider.ts:51-134` — throw `not implemented yet`.
8. **Optional-Service Mock Adapters:** `lib/video/cloudflare-stream.ts` (`external_mock`) and `lib/domains/cloudflare-adapter.ts` (`MockCloudflareSaasClient`) when Cloudflare env vars are absent.
