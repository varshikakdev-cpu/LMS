# HOTTN (MAKT LMS) — Phase 0 Enterprise Discovery & Commercial Readiness Audit

**Audit Type:** Read-Only Phase 0 Discovery (No application code, migrations, or production data modified)  
**Repository:** `/Users/apple/Documents/vr1/makt-lms`  
**Production Target:** `https://hottn.com/`  
**Date:** 2026-12-12  

---

## 1. Executive Product Assessment

HOTTN (`makt-lms`) is a **multi-tenant B2B2C AI-powered Education SaaS platform** built on Next.js 16 (`16.4.6`), React 19 (`19.3.1`), Supabase (PostgreSQL + Auth + RLS across 335 migrations), Vercel AI SDK (`ai` `7.0.142`), `@measured/puck` (`0.20.2`), and Sandpack (`@codesandbox/sandpack-react` `2.20.0`). It is far beyond an MVP: it already includes multi-tenant subdomain/custom-domain routing, 4 distinct portals (Public/Marketplace, Student, Teacher, Organization Admin, plus Super Admin `/platform`), BYOK AI across 9 providers, an MCP-connected AI Course Architect, a course-aware AI Tutor (`Aristotle`), voice/speaking exercises, Sandpack coding challenges, cryptographic verifiable certificates, multi-provider payments (Stripe Connect, PayPal, Solana, Binance, Manual/UPI, partial Razorpay), Puck landing-page builder, and a standalone `mcp-server/`.

However, **commercial readiness is currently blocked by specific P0/P1 gaps**:
1. **Security & Quota Gaps:** `/api/storage/upload` does not verify tenant membership (`tenant_users`) or enforce plan storage limits, and buffers up to 500 MB into Node RAM before writing to VPS disk.
2. **Incomplete Payment Integration:** Razorpay routes (`/api/payments/razorpay/create-order`, `/api/payments/razorpay/verify`) are disconnected from `payment_orchestration_orders` and trust client-supplied `amount` rather than DB product/plan pricing.
3. **Reliability / Baseline Debt:** `next.config.ts` sets `typescript: { ignoreBuildErrors: true }`; `npm run test:unit` baseline shows **9 failed files (19 failed tests) out of 395 files (5,311 tests)**; rate limiting (`lib/rate-limit.ts`) uses per-process `LRUCache` (not shared across PM2 cluster workers).
4. **Commercial Gaps vs Competitors:** Missing Education CRM (enquiry/counselling/admissions pipeline), incomplete Tamil (`ta`) parity in SEO/AI schemas (`app/sitemap.xml/route.ts`, `app/api/chat/course-architect/route.ts`, `app/api/landing/chat/route.ts`), and stubbed per-tenant SMTP fields (`components/admin/email-settings-form.tsx` stored but unused by `lib/email/send.ts`).

---

## 2. Existing Architecture Inventory (Verified)

| Layer | Verified Implementation |
|---|---|
| **Frontend & Routing** | Next.js `16.4.6` (`output: 'standalone'`), React `19.3.1`, Tailwind CSS v4, `next-intl` (`locales = ['en', 'es', 'ta']` in `i18n.ts`), `@measured/puck` `0.20.2`, Sentry (`@sentry/nextjs`). |
| **Multi-Tenancy** | `proxy.ts` resolves subdomain / custom domain → `x-tenant-id` / `x-user-role`; suspended tenants redirect to `/en/auth/login?suspended=1&org=...`. |
| **Database & Auth** | Supabase PostgreSQL (`335` migrations in `supabase/migrations/`), RLS + `tenant_users` membership, `super_admins`, `custom_access_token_hook`. |
| **AI Subsystem** | Vercel AI SDK (`7.0.142`) + 9 providers (Google, Groq, OpenRouter, OpenAI, Anthropic, Mistral, DeepSeek, xAI, AssemblyAI) via `lib/ai/tenant-ai.ts` (BYOK encrypted), Langfuse tracing, `mcp-server/` for Course Architect. |
| **Storage & Video** | Hybrid: Supabase Storage + 500 GB VPS local disk via `app/api/storage/upload/route.ts` and `app/api/storage/files/[...path]/route.ts` (HTTP `206` Range + `HEAD`). |
| **Payments** | `lib/payments/types.ts` + M9 orchestrator (`lib/payments/m9/orchestrator.ts`): Stripe Connect, PayPal, Solana Pay, Binance Personal, Manual/UPI, Razorpay adapter (`lib/payments/m9/razorpay-adapter.ts`). |
| **Background Jobs** | 17 cron endpoints under `app/api/cron/` secured by `CRON_SECRET`. |
| **Deployment** | VPS (`138.252.201.176`), PM2 (`ecosystem.config.cjs`), Nginx reverse proxy behind Cloudflare. |

---

## 3. Complete Feature Inventory & Classification

| Module / Feature | Route / Location | Classification | Evidence / Notes |
|---|---|---|---|
| **Multi-tenant Subdomain & Custom Domain** | `proxy.ts`, `app/api/domains/` | **Fully implemented and verified** | Tenant isolation via `x-tenant-id`, custom domain verification APIs. |
| **Public Website & Marketplace** | `app/[locale]/(public)/**` | **Implemented but requires improvement** | All 14 public routes return HTTP `200`; needs clearer positioning, genuine product previews, and `ta` SEO parity. |
| **AI Course Architect (MCP)** | `app/api/chat/course-architect/route.ts`, `mcp-server/` | **Implemented but requires improvement** | Full tool-calling course authoring; schema restricts `locale` to `['en', 'es']` (missing `ta`). |
| **AI Starter Course Generator** | `app/api/admin/courses/generate-starter/route.ts`, `app/actions/admin/ai-course.ts` | **Fully implemented and verified** | Streaming keepalive prevents Cloudflare `524`; rate-limited (`5/hr`). |
| **Personal AI Tutor (Aristotle)** | `app/api/chat/aristotle/route.ts`, `lib/ai/aristotle-prompt.ts` | **Fully implemented and verified** | Enrollment check (`hasCourseAccess`), governance policy engine, rate & usage limits, session summaries. |
| **AI Landing Page Builder (Page Architect)** | `app/api/landing/chat/route.ts`, `lib/puck/` | **Implemented but requires improvement** | Paid-plan gated BYOK Puck editor; `locale` enum omits `'ta'`. |
| **Student Learning Experience** | `app/[locale]/dashboard/student/courses/[courseId]/lessons/[lessonId]/page.tsx` | **Fully implemented and verified** | MDX + Video (YouTube/Vimeo/VPS upload), notes, progress, checkpoints. |
| **Assessments & AI Auto-Grading** | `app/[locale]/dashboard/student/.../exams/`, `app/api/exercises/evaluate/route.ts` | **Fully implemented and verified** | Grading secrets separated from student rows; rubric + AI grading. |
| **Practical Coding & Speech Labs** | `components/exercises/code-challenge-wrapper.tsx`, `audio-exercise.tsx` | **Partially implemented** | Browser Sandpack (JS/TS/React) + Whisper speech labs work; **SQL / backend Python / isolated server code execution** is **Missing**. |
| **Verifiable Certificates** | `app/[locale]/verify/[code]/page.tsx`, `app/api/certificates/` | **Fully implemented and verified** | Public verification route, QR/share, key management. |
| **Community & Gamification** | `app/actions/community.ts`, `app/api/gamification/` | **Fully implemented and verified** | Course & school community, moderation, leagues/leaderboard. |
| **Live Classes / Meetings** | `app/actions/online-meetings.ts`, `components/meetings/meeting-room-client.tsx` | **Implemented but requires improvement** | Supports `builtin` (embedded Jitsi `meet.jit.si`), Google Meet, Zoom, custom URL; lacks automated attendance sync & recording ingestion. |
| **Organization Admin & Marketing** | `app/[locale]/dashboard/admin/**` | **Implemented but requires improvement** | Users/invites, products, plans, revenue, marketing (Meta Pixel, GA4, promo bar, WhatsApp FAB, UTM builder), support tickets; **per-tenant SMTP fields are UI-only** (`lib/email/send.ts` uses platform Resend/Mailgun). |
| **Super Admin Portal** | `app/[locale]/platform/**` | **Fully implemented and verified** | Orgs, suspend/delete, impersonation, support tickets + bell polling, plans, payouts, referrals, marketplace moderation. |
| **Razorpay Checkout** | `app/api/payments/razorpay/**`, `app/api/payments/webhook/razorpay/route.ts` | **Partially implemented** | Webhook uses `m9_transition_payment_order`, but `create-order` trusts client `amount` and `verify` does not grant entitlements; not wired into student checkout UI. |
| **Education CRM (Enquiries / Leads / Counselling)** | N/A (`grep` confirmed absent) | **Missing** | No enquiry form pipeline, lead stages, or counselling scheduler exists. |
| **AI Academy Manager (Autonomous Orchestrator)** | N/A | **Missing** | Proposed Phase 11 flagship; must wait until P0/P1 foundation is solid. |

---

## 4. Security, Performance, & SEO Findings Register

| ID | Module / File | Severity | Verified Evidence | Recommended Fix |
|---|---|---|---|---|
| **SEC-01** | `app/api/storage/upload/route.ts` | **P0** | Checks `supabase.auth.getUser()` only; **does not verify `tenant_users` membership/role** for `tenantId` and **does not enforce plan storage quotas**. | Verify active `teacher`/`admin` membership in `tenant_users` for `tenantId`; enforce plan storage limit before writing; stream upload to disk instead of `file.arrayBuffer()`. |
| **SEC-02** | `app/api/payments/razorpay/create-order/route.ts`, `verify/route.ts` | **P0** | `create-order` accepts arbitrary `body.amount` from client; `verify` returns `{ verified: true }` without creating/updating `payment_orchestration_orders` or granting entitlements. | Compute amount server-side from `products`/`platform_plans`; create `payment_orchestration_orders` row; fulfill atomically via webhook/verified transition. |
| **SEC-03** | Live HTTP headers (`https://hottn.com/en`) & `next.config.ts` | **P1** | Duplicate `referrer-policy` headers (`strict-origin-when-cross-origin` + `same-origin`); missing `Content-Security-Policy` and `Strict-Transport-Security`; `x-powered-by: Next.js` exposed. | Remove conflicting Nginx `Referrer-Policy`, set `poweredByHeader: false` in `next.config.ts`, add HSTS + staged CSP. |
| **REL-01** | `next.config.ts` & `npm run test:unit` | **P1** | `typescript: { ignoreBuildErrors: true }`; `npm run test:unit` baseline has **9 failed test files (19 failed tests)** out of 395 files (5,311 tests), including `tests/unit/unbounded-read-guard.test.ts`. | Fix the 9 failing unit test suites and restore strict build/CI typecheck gate. |
| **PERF-01** | `app/api/storage/upload/route.ts` & `lib/rate-limit.ts` | **P1** | 500 MB upload buffered fully in RAM (`Buffer.from(await file.arrayBuffer())`); `LRUCache` rate limiter is per-worker in PM2 cluster mode. | Stream multipart/file writes to disk; keep single/sticky rate-limit or DB/lightweight counter where cross-worker enforcement matters. |
| **SEO-01** | `app/sitemap.xml/route.ts` | **P1** | `LOCALES = ['en', 'es']` omits `'ta'`; `STATIC_PATHS` omits `/features` and `/contact`. | Add `'ta'` to `LOCALES` and include `/features` and `/contact` in `STATIC_PATHS`. |
| **UX-01** | `components/admin/email-settings-form.tsx` vs `lib/email/send.ts` | **P2** | Admin UI collects SMTP host/port/user/password, which `lib/email/send.ts` never reads. | Either hide/remove unused SMTP inputs and clearly show platform-managed email, or implement per-tenant SMTP/Resend sending cleanly. |

---

## 5. Competitor Feature-Gap Matrix (Summary)

| Capability | HOTTN (Current) | Thinkific / Teachable / Kajabi | LearnWorlds | Graphy / Classplus (India) | Skool | Canvas / Moodle |
|---|---|---|---|---|---|---|
| **Multi-Tenant White-Label SaaS** | Yes (subdomains + custom domains) | Yes | Yes | Yes (+ mobile apps) | Sub-communities | Institutional |
| **AI Course Builder** | Strong (BYOK 9 providers + MCP) | Basic outline/quiz AI | Strong (interactive + transcription) | Basic | Minimal | IgniteAI / Moodle AI |
| **AI Tutor** | Strong (`Aristotle`, course-aware + governance) | Basic/Add-on | Limited | Chat support | No | Study tools / plugins |
| **Website Builder** | Puck + AI Page Architect | Drag-and-drop | Strong templates | Template-based | Fixed layout | No |
| **Education CRM & Leads** | **Missing** | Kajabi strong (funnels/CRM) | Basic | **Strong** (enquiry/counselling) | No | No |
| **India Pricing & UPI/Razorpay** | INR plans + UPI manual; **Razorpay incomplete** | USD-heavy ($) | USD-heavy ($) | **Native INR + Razorpay/UPI** | $99/mo flat | Institutional |
| **Native Mobile App** | No (responsive web / PWA) | Branded/iOS | Branded app | **Core strength (Android/iOS)** | Mobile app | Mobile app |
| **Practical Coding Labs** | Browser Sandpack (JS/TS) | No | No | No | No | LTI tools |

---

## 6. Prioritized Roadmap (P0 → P4)

- **P0 (Critical — Milestone 1):** Fix `app/api/storage/upload/route.ts` tenant auth + plan quota + streaming write; fix or disable incomplete Razorpay client-amount endpoints (`create-order`/`verify`) until wired to M9 orchestrator; resolve conflicting `Referrer-Policy` / security headers.
- **P1 (High Priority — Commercial Readiness):** Fix the 9 failing unit test files (`npm run test:unit`); add `'ta'` + `/features` + `/contact` to `app/sitemap.xml/route.ts` and `ta` enum support in AI routes; unify `/platform-pricing` vs `/pricing` navigation & public homepage conversion copy; resolve unused per-tenant SMTP UI confusion.
- **P2 (Growth):** Complete end-to-end Razorpay + UPI checkout flow for Indian academies & students; lightweight Education CRM (Enquiry → Contacted → Interested → Counselling → Admission Pending → Enrolled); attendance/recording workflow for Live Classes; SQL/Python sandbox extension where justified.
- **P3 (Expansion):** Consent-based WhatsApp Business API & email campaign automation; cohort analytics; guarded AI Academy Manager orchestrator built atop existing MCP/BYOK services.
- **P4 (Future / Defer):** Custom WebRTC video conferencing infrastructure (keep Jitsi/Zoom/Meet); unrestricted freeform CSS/JS website builder; microservices / Kubernetes / Redis cluster before single-VPS bottlenecks are measured.
