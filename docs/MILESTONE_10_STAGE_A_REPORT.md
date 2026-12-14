# HOTTN — Milestone 10 (M10-A): Unified AI Academy Operating System — Discovery & Architecture

**Stage:** M10-A (Read-Only Discovery & Architecture — zero application code or migrations modified)  
**Baseline:** `main` at `703649a3`, `400` unit test files (`5,331` tests passed), `tsc -p tsconfig.app.json --noEmit` (`0` errors)  
**Date:** 2026-12-14  

---

## 1. Milestone 7–9 Regression Gate Findings

| ID | Module | Severity | Verified Evidence | M10-B Fix |
|---|---|---|---|---|
| **REG-M10-01** | `app/actions/admin/academy-manager.ts`, `app/actions/teacher/ai-curriculum.ts` | **P1 (Durable Idempotency)** | `RECENT_ACADEMY_EXECUTIONS` and `RECENT_CURRICULUM_EXECUTIONS` are in-memory `Map`s that are lost on PM2 restart and do not validate payload mismatch when reusing a key. | Persist idempotency records durably in `tenant_settings` (`academy_idem_<sha256>`) with payload hash check (reject key reuse with mismatched payload) + return original result on retry. |
| **REG-M10-02** | `lib/ai/aristotle-modes.ts` (`authorizeAristotleMode`) | **P1 (Exam State Accuracy)** | `exam_submissions` rows are created on submission (`20260126190500_lms_complete.sql`), so `score IS NULL` represents *submitted awaiting review*, not *currently taking an exam*. Blocking all `tutor_assistance` across all lessons whenever any exam has `score IS NULL` locks students out of normal lesson study. | Block all course-bound modes on active exam pages (`/exams/\d+` excluding `/result`/`/review`), block `assessment_feedback` when `score IS NULL`, and allow normal lesson study (`/lessons/\d+`) while keeping `SECRET_REQUEST_PATTERNS` + system prompt exam-answer lockouts active. |
| **REG-M10-03** | `lib/ai/document-extractor.ts` & `curriculum-builder-panel.tsx` | **P1 (PDF Security & Disclosure)** | `extractSourceDocumentText` checks `.pdf` extension/MIME without `%PDF-` magic bytes, calls `zlib.inflateSync(streamBytes)` without `maxOutputLength`, and truncates at `24,000` chars without disclosing `truncated: true`. | Validate `%PDF-` header bytes, set `maxOutputLength: 2 * 1024 * 1024` + stream count cap (`200`), and return `truncated: boolean` disclosed in `CurriculumBuilderPanel`. |

---

## 2. Existing Module Integration Matrix

| Capability | Existing Location | Auth / Scope | Readiness | Integration into Unified Workspace |
|---|---|---|---|---|
| **AI Academy Manager** | `app/actions/admin/academy-manager.ts` | `admin` (`tenant_users` active) | **Ready (needs durable idempotency)** | Core blueprint generator & draft creator for **AI Academy**. |
| **AI Course Architect** | `app/[locale]/dashboard/teacher/courses/ai/page.tsx`, `ai-curriculum.ts` | `teacher` / `admin` | **Ready** | Deep-link `/dashboard/teacher/courses/ai?courseId=<id>` from Academy Workspace; refresh readiness on return. |
| **Page Architect / Website Builder** | `app/[locale]/dashboard/admin/landing-page/page.tsx`, `app/actions/admin/landing-pages.ts` | `admin` | **Ready** | Already supports `?newForCourse=<courseId>` to open/create a draft course sales page without overwriting published pages! |
| **Commercial Products & Payments** | `app/actions/admin/products.ts`, `app/[locale]/(public)/checkout/page.tsx`, `lib/payments/m9/` | `admin` | **Ready (Razorpay keys optional)** | Link `/dashboard/admin/products/<id>/edit`; inspect `payment_accounts` / Stripe / Razorpay env status for launch readiness. |
| **Education CRM & Public Enquiries** | `app/[locale]/dashboard/admin/crm/`, `app/api/leads/route.ts`, `lead-enquiry-form.tsx` | `admin` / `teacher` | **Ready** | Link `/dashboard/admin/crm`; count active leads/courses for readiness. |
| **Marketing Studio** | `app/[locale]/dashboard/admin/marketing/`, `campaign-studio.tsx` | `admin` | **Ready** | Embed/link Campaign Copy Studio without duplicating it; keep `AI Generated` vs `Template Fallback` badges. |
| **Aristotle AI Tutor** | `app/api/aristotle/tutor/route.ts`, `components/teacher/aristotle-config.tsx` | `student` (enrolled) / `teacher` | **Ready** | Check `course_ai_tutors.enabled` + BYOK `getTenantAiEnabled()` for readiness. |
| **Workflow Persistence** | `tenant_settings` (`setting_key = 'academy_workspace_state'`) | `admin` | **Ready (zero new tables)** | Store reference-only state (`{ objective, courseId, productId, pageSlug, updatedAt }`) in `tenant_settings` — no duplicate data! |

---

## 3. Minimal Unified Architecture Proposal (M10-B & M10-C)

1. **Create dedicated branch** `milestone-10/unified-academy-workspace` from `main` (`703649a3`).
2. **M10-B (Regression Fixes + Persistent AI Academy Workspace):**
   - Fix `REG-M10-01` (durable idempotency in `tenant_settings`), `REG-M10-02` (accurate exam state in `aristotle-modes.ts`), and `REG-M10-03` (PDF magic bytes, `maxOutputLength`, `truncated` flag).
   - Create `app/actions/admin/academy-workspace.ts`:
     - `getAcademyWorkspaceState()`: reads `academy_workspace_state` from `tenant_settings`, hydrates live authoritative status from `courses`, `lessons`, `course_modules`, `products`, `landing_pages`, `course_ai_tutors`, `education_leads`, `tenant_settings` (marketing/AI), and payment readiness, and computes **evidence-based Launch Readiness** (mandatory blockers vs optional recommendations).
     - `saveAcademyWorkspaceRef(...)`: saves/resumes workspace objective & linked IDs across logouts/restarts.
   - Create **AI Academy** workspace page at `app/[locale]/dashboard/admin/academy/page.tsx` + `academy-workspace-client.tsx` and add **AI Academy** to `components/app-sidebar.tsx` (admin nav).
3. **M10-C (Unified Cross-Module Connections):**
   - Connect Step 1 (Guided Academy Setup via `proposeAcademyBlueprint` + `executeApprovedAcademyBlueprint`), Step 2 (Course Architect `/dashboard/teacher/courses/ai?courseId=...`), Step 3 (Page Architect `/dashboard/admin/landing-page?newForCourse=...`), Step 4 (Commercial Product `/dashboard/admin/products/.../edit` + Payment Gateway status), Step 5 (Marketing `/dashboard/admin/marketing` & CRM `/dashboard/admin/crm`), and Step 6 (Aristotle AI Tutor readiness & Launch Readiness checklist).
4. **Release Identity Verification (`/api/health`):**
   - Add a lightweight read-only `GET /api/health` returning `{ ok: true, deploymentId: resolveDeploymentId() ?? null }` so production deploys can verify the exact build SHA instead of relying solely on HTTP 200.

---

## 4. Recommendation for M10-B: **CONDITIONAL GO**
- **Condition:** Proceed with **M10-B** on branch `milestone-10/unified-academy-workspace` **only after your explicit approval**.
