# HOTTN V1.0 — Business Workflow Audit (4 Customer Personas)

**Audit Date:** 2026-12-16  
**Scope:** End-to-end code & live-route trace across Academy Founder, Teacher, Student, and Platform Super Admin.

---

## 1. Persona 1 — Academy Founder (Launch 30-day Python Course @ ₹2,999 INR)

| Step | Status | Evidence & Friction |
| :--- | :---: | :--- |
| 1. Registration & Academy Creation | **WORKING** | `create-school` → `supabase.rpc('create_school')` with `defaultCurrencyForCountry('IN')` (`INR`). |
| 2. Branding | **WORKING** | `/dashboard/admin/appearance` (`ThemeKitPicker`, `BrandingSettingsForm`). |
| 3. Course Generation (Academy Manager / Starter) | **WORKING** | `executeApprovedAcademyBlueprint` creates `draft` course/lessons + `inactive` ₹2,999 INR product (`manual`). Requires manual publish. |
| 4. Teacher Assignment | **BROKEN** | Admin course creation hardcodes `author_id: userId` (Admin). **No UI or action exists to reassign `author_id` to an invited Teacher**, and teacher actions block non-author teachers (`author_id !== user.id`). |
| 5. Pricing & Website Publication | **WORKING** | `/dashboard/admin/products` + `/dashboard/admin/landing-page` → `/p/[slug]`. |
| 6. Marketing & Lead CRM | **PARTIALLY WORKING** | `/api/leads` → `education_leads` → `/dashboard/admin/crm` & `/marketing` work; Resend signed webhook (`200 OK`) still pending founder test. |
| 7. Enrollment (Razorpay vs Manual) | **BROKEN (Razorpay) / WORKING (Manual)** | **Manual (`/checkout/manual`):** Admin confirms → `transactions` → `after_transaction_insert` creates `enrollments`. **Razorpay:** No frontend checkout UI calls `razorpay/create-order`, and `m9_transition_payment_order` never creates `transactions` or `enrollments`. |
| 8. Revenue & BI Reporting | **BROKEN (`/reports`) / WORKING (`/revenue`)** | `/dashboard/admin/reports` is **unreachable** from sidebar, queries non-existent `crm_leads` (`0` leads), and divides major-unit `transactions.amount` by `100` (shows ₹2,999 as `INR 29.99`). `/dashboard/admin/revenue` is accurate. |

**Verdict for Persona 1:** Cannot run automated Razorpay INR checkout or assign admin-created courses to teachers; manual payment launch works.

---

## 2. Persona 2 — Teacher

| Step | Status | Evidence & Friction |
| :--- | :---: | :--- |
| Course, Module, Lesson, Slides Studio | **WORKING** | `teacher/courses/new`, `CurriculumBuilder`, `lessons/[lessonId]`, `PresentationStudioPanel` (missing `author_id` check on `ai-presentation.ts`). |
| Student Management | **PARTIAL** | Can view enrolled students & progress (`CourseStudentsTable`), but cannot enroll/unenroll or access admin-created courses (`author_id !== userId`). |
| Exercises, Exams, AI Grading, Certificates | **WORKING** | Full authoring, preview, AI auto-grading + teacher review, and certificate issuance. |
| Progress Analytics | **PARTIAL** | `/teacher/courses/[courseId]/analytics` requires `author_id === userId` AND Pro+ plan (`advanced` analytics tier). |

---

## 3. Persona 3 — Student

| Step | Status | Evidence & Friction |
| :--- | :---: | :--- |
| Registration & Discovery | **WORKING** | `/auth/sign-up`, `/join-school`, `/courses`, `/dashboard/student/browse`, `/store` (note: `/en/courses` currently empty on prod; mobile nav missing below `768px`). |
| Enrollment | **PARTIAL** | Free & Manual checkout work; Razorpay unwired; Marketplace paid checkout shows `'Checkout (Coming Soon)'`. |
| Course, Video, Notes, Offline | **WORKING** | Lesson player, `lesson-notes`, and M16 offline storage/sync (`/offline`, `/api/student/offline-sync`). |
| AI Tutoring (Aristotle + Voice) | **PARTIAL** | In-course `AristotlePanel` + Web Speech voice works (BYOK-gated); `/dashboard/student/ai-assistant` unexpectedly shows a Claude MCP setup card instead of Aristotle chat. |
| Practice, Exams, Progress, Certs, Community | **WORKING** | Exercises, challenges, exam review, M13-B Adaptive Study Plan, certificates, and community spaces work (streak calendar dots are simulated). |

---

## 4. Persona 4 — Platform Super Admin

| Step | Status | Evidence & Friction |
| :--- | :---: | :--- |
| Permissions & Tenant Management | **WORKING** | `isSuperAdmin()` guard on `/platform/*`, tenant CRUD, audited magic-link impersonation. |
| Billing, Plans, Revenue, Payouts, Support | **WORKING** | `/platform/plans`, `/billing-health`, `/revenue`, `/payouts`, `/support`, `/webhooks`, `/api/health`. |
| Pilot Customer Acceptance | **NOT TESTED** | No genuine pilot customer UAT walkthrough executed yet. |
