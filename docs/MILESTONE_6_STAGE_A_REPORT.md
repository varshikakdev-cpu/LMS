# HOTTN — Milestone 6 Stage A: Read-Only Verification & Next-Gen AI Architecture Proposal

**Stage:** Stage A (Read-Only Verification — zero application code or production data modified)  
**Branch:** `milestone-1/p0-security-and-baseline`  
**Commit:** `12eefc70` (`104 files changed, 5964 insertions(+), 284 deletions(-)` vs `origin/main` `128d8828`)  
**Production:** `https://hottn.com/`  
**Date:** 2026-12-12  

---

## 1. Verified Baseline Status
- **Git Branch & Commit:** `milestone-1/p0-security-and-baseline` at `12eefc70` (`origin/milestone-1/p0-security-and-baseline` is in sync). Note: local `main` branch does not exist; `origin/main` is at `128d8828`.
- **TypeScript (`./node_modules/.bin/tsc -p tsconfig.app.json --noEmit`):** Verified `0` errors on `12eefc70`. (`npm run typecheck` against root `tsconfig.json` hits Node 8 GB heap OOM, as documented in `next.config.ts`).
- **Unit Tests (`npm run test:unit`):** Verified **397/397 files, 5,319/5,319 tests passed** on `12eefc70` (with loopback socket access for `tests/unit/siem-transport-guard.test.ts`).
- **Dependency Audit (`npm audit --omit=dev`):** Blocked in offline sandbox (`ENOTFOUND registry.npmjs.org`); must be run in an online environment or CI before `main` merge.
- **Database Migrations:** `20261215000000` through `20261220000000` applied to remote Supabase (`Finished supabase db push`).

## 2. Existing Feature Inventory & Milestone 1–5 Acceptance Results
| Milestone / Area | Status | Evidence |
|---|---|---|
| **M1: Storage Upload Auth, Quota & Streaming** | **Accepted (with concurrency gap)** | `app/api/storage/upload/route.ts` enforces `teacher`/`admin`/`super_admin`, per-plan quotas (`PLAN_STORAGE_QUOTA_MB`), and `saveLocalFileStream`. |
| **M1: Razorpay Server Pricing & M9 Linkage** | **Backend Hardened; UI Incomplete** | `create-order` computes price server-side and links `payment_orchestration_orders`; returns `503` without `RAZORPAY_*` keys; not wired into `components/public/checkout-form.tsx`. |
| **M1: Security Headers** | **Partial (Nginx duplicate)** | `x-powered-by` removed, `Strict-Transport-Security` active on `hottn.com`; Nginx Vhost still emits duplicate `referrer-policy: same-origin`, `x-content-type-options`, `x-frame-options`. |
| **M2: Tamil (`ta`) SEO/AI Parity & Email UI** | **Accepted** | `sitemap.xml` includes `/ta`, `/features`, `/contact`; Course & Page Architect accept `ta`; Email Settings SMTP inputs collapsed. |
| **M3 & M4: Education CRM & Public Enquiry** | **MVP Live; Needs Stage B Depth** | `education_leads` + `POST /api/leads` + `/dashboard/admin/crm` + `LeadEnquiryForm` on `SchoolLandingPage` live; missing detail drawer, activity timeline, duplicate detection, follow-up reminders, staff assignment, CSV export, and one-click enrollment conversion. |
| **M3 & M4: Live-Class Attendance** | **Accepted** | `meeting_attendance` upserts on room join; `Attended: N` displayed in `meetings-workspace.tsx`. |
| **M5: Campaign Copy Studio & Academy Planner** | **Accepted (needs AI/Template badge)** | `campaign-studio.tsx` works with BYOK AI or template fallback; lacks persistent `AI Generated` vs `Template Fallback` badge on output cards. |

## 3. Newly Identified Defects (Stage B Targets)
1. **DEF-01 (Super Admin Org Navigation Clarity):** `app/[locale]/platform/tenants/page.tsx` and `tenant-actions-menu.tsx` mix `View Details`, `Impersonate User`, and an unlabeled `↗` icon (`Open in new tab`). Admins/operators confuse `↗` (Public Website) with opening the organization's Admin Dashboard or managing users/usage.
2. **DEF-02 (CRM Functional Depth):** `POST /api/leads` allows duplicate enquiries for the same `(tenant_id, email)` without deduplicating/updating; `crm-client.tsx` lacks lead detail modal/timeline, follow-up date/overdue filter, staff assignment, CSV export, and convert-to-enrollment action.
3. **DEF-03 (AI vs Template Transparency):** `components/admin/marketing/campaign-studio.tsx` shows AI vs template distinction only in a transient toast, not as a persistent badge on generated drafts/plans.
4. **DEF-04 (Tenants List Unbounded Subquery):** `app/[locale]/platform/tenants/page.tsx` runs `courses` and `tenant_users` `.in('tenant_id', tenantIds)` even when `tenantIds` is empty and without an explicit `.limit()` on `coursesResult`.

## 4. Security Findings
- **SEC-M6-01 (Duplicate Nginx `Referrer-Policy`):** Live `https://hottn.com/en` returns both `strict-origin-when-cross-origin` (Next.js) and `same-origin` (Nginx Vhost). Keep Next.js's `strict-origin-when-cross-origin` (required for YouTube embeds!) and remove the Nginx Vhost duplicates (`Referrer-Policy`, `X-Frame-Options`, `X-Content-Type-Options`) in CloudPanel.
- **SEC-M6-02 (Storage Quota TOCTOU Race):** `app/api/storage/upload/route.ts` checks `SUM(size_bytes)` before streaming; concurrent uploads from the same tenant could exceed the plan quota slightly until serialized or checked post-write. Also `profile-media` and `tenant-assets` are not logged in `tenant_assets`.
- **SEC-M6-03 (Impersonation Auditing):** `impersonate-dialog.tsx` calls `impersonateUser(userId, tenantId)` — Stage B should verify audit-log entries are recorded for every impersonation session.

## 5. Payment Readiness Status
- **Working Live:** Stripe Connect, PayPal, LemonSqueezy, Solana, Binance Personal, Manual/UPI (`checkout-form.tsx` + `app/api/payments/checkout/route.ts`).
- **Blocked on External Keys & UI:** Razorpay returns `503` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` not set on VPS `.env.local`), and `checkout-form.tsx` has no Razorpay UI branch yet.

## 6. Performance Measurements (Live `https://hottn.com/`, 2026-12-12)
- `GET https://hottn.com/en`: `HTTP 200`, `0.81s` total, `511 KB` HTML
- `GET https://hottn.com/ta`: `HTTP 200`, `0.46s` total, `538 KB` HTML
- `GET https://hottn.com/en/platform-pricing`: `HTTP 200`, `0.55s` total, `558 KB` HTML
- `GET https://hottn.com/en/courses`: `HTTP 200`, `0.56s` total, `502 KB` HTML
- `GET https://makt-pvt-ltd.hottn.com/en`: `HTTP 200`, `1.40s` total, `510 KB` HTML

## 7. AI Infrastructure & Gap Matrix (Stage C Proposal)
| AI Capability | Current State | Gaps | Minimal Milestone 7 Proposal |
|---|---|---|---|
| **Course Architect** | `app/api/chat/course-architect/route.ts` + `mcp-server/` (`en`/`es`/`ta`). Topic-to-course, lessons, exercises, exams. | `sanitizeLastUserAttachments` drops PDFs/docs; no partial lesson regeneration UI or version history. | Extend existing route to extract text from uploaded PDF/DOCX (`pdf-parse`/server extractor) into prompt context; add `regenerateLesson` action. |
| **Personal AI Tutor (Aristotle)** | `app/api/chat/aristotle/route.ts`, `lib/ai/aristotle-prompt.ts` (answer-leakage guard + hint ladder), `lib/ai/rag/` (behind `MAKT_ARISTOTLE_RAG_ENABLED=true`). | RAG flag disabled by default; no explicit minor-safety age flag. | Enable `MAKT_ARISTOTLE_RAG_ENABLED=true` per tenant with existing `lib/ai/rag/` + `budget-engine.ts`; add minor-safe system guardrail flag on `tenants`. |
| **AI Academy Manager** | `generateAcademyLaunchPlan` returns markdown blueprint only. | Does not execute plan steps into draft courses/pages/products. | Evolve into **2-step Approval Plan**: (1) generate typed JSON blueprint (`course`, `modules`, `product`, `landingTemplate`), (2) user approves → idempotent orchestrator calls existing `createCourse`, `createProduct`, `updateLandingPage` as **drafts** with audit log. |
| **Campaign Copy Studio** | `generateCampaignDraft` + fallback templates. | Lacks persistent `AI Generated` vs `Template Fallback` badge. | Add persistent badge in Stage B; keep human-approval-only copy workflow until WhatsApp Business API credentials are approved. |

## 8. External Configuration Blockers & Remaining Business Decisions
- **Blockers:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (needed for live Razorpay); CloudPanel Vhost duplicate headers; `npm audit` offline in sandbox.
- **Business Decisions Needed:** (1) Enable `MAKT_ARISTOTLE_RAG_ENABLED=true` globally or per-plan? (2) Allow Razorpay in student checkout only, or also platform SaaS billing?

## 9. Release Recommendation for Stage B: **CONDITIONAL GO**
- **Recommended Stage B Scope (Stabilization):**
  1. Clarify Super Admin Organization Navigation (`Manage Organization`, `Open Public Website`, `Open Organization Dashboard` via audited impersonation, `Manage Users`, `Billing & Usage`).
  2. Upgrade Education CRM (`lead detail drawer`, `notes & follow-up dates`, `overdue filter`, `staff assignment`, `duplicate detection` in `POST /api/leads`, `CSV export`, and `Convert to Enrollment` bridge).
  3. Add persistent `AI Generated` vs `Template Fallback` badges in `CampaignStudio`.
  4. Fix `TenantsPage` empty `tenantIds` guard + `.limit()` on `coursesResult`.
- **Gate:** Awaiting your explicit approval to begin **Stage B** (no Stage C future AI modules will be built during Milestone 6).
