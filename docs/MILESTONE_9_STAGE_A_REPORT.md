# HOTTN — Milestone 9 (M9-A): Advanced AI Course Architect — Discovery & Regression Audit

**Stage:** M9-A (Read-Only Discovery & Design — zero application code or migrations modified)  
**Baseline:** `main` at `1fe4f698`, `399` unit test files (`5,328` tests passed), `tsc -p tsconfig.app.json --noEmit` (`0` errors)  
**Date:** 2026-12-14  

---

## 1. Milestone 7 & 8 Regression Gate Findings

| ID | Module | Severity | Verified Finding | M9-B Remediation |
|---|---|---|---|---|
| **REG-M8-01** | `lib/ai/aristotle-modes.ts` (`authorizeAristotleMode`) | **P0 (Exam Integrity)** | Active unsubmitted exam detection only runs when `contextPage` matches `/\/exams\/\d+/`. A direct API call with `contextPage: null` or `/lessons/1` (or a second browser tab) bypasses the active-exam lock while an unsubmitted `exam_submissions` row exists. | Query `exam_submissions` (`score IS NULL`) joined with `exams.course_id = courseId` for `(student_id, tenant_id)` **regardless of `contextPage`**. |
| **REG-M7-01** | `app/actions/admin/academy-manager.ts` (`executeApprovedAcademyBlueprint`) | **P1 (Idempotency)** | Uses a 5-minute `(tenant_id, author_id, title, status='draft')` check rather than an explicit request `idempotencyKey`. | Accept and enforce an explicit `idempotencyKey` from the approval UI + server-side in-flight lock / key dedup so retried approvals are idempotent without blocking intentional separate courses. |
| **REG-M9-01** | `app/[locale]/dashboard/teacher/courses/ai/page.tsx` & `course-architect-workspace.tsx` | **P1 (Tamil Parity)** | `CourseArchitectPage` hardcodes `locale = (await getLocale()) === 'es' ? 'es' : 'en'`, dropping `'ta'` even though `/api/chat/course-architect` now accepts `'ta'`. | Support `'en' | 'es' | 'ta'` end-to-end in `CourseArchitectPage` and `CourseArchitectWorkspace`. |

---

## 2. Existing Course Architect & Authoring Feature-Gap Matrix

| Capability | Existing Implementation | Classification | Gaps |
|---|---|---|---|
| **Course Architect Chat + Blueprint** | `app/[locale]/dashboard/teacher/courses/ai/page.tsx`, `components/teacher/course-architect/*`, `app/api/chat/course-architect/route.ts`, `mcp-server/` | **Fully implemented (needs `ta` UI prop & source docs)** | `CourseArchitectPage` omits `'ta'`; `sanitizeLastUserAttachments` drops non-image files (PDF/DOCX/TXT/MD). |
| **Prompt-to-Starter Course** | `app/actions/admin/ai-course.ts` (`generateStarterCourse`), `app/api/admin/courses/generate-starter/route.ts` | **Fully implemented** | Flat lesson stubs (max 8); does not create `course_modules`, prerequisites, objectives, or source-grounded drafts. |
| **Lesson Question Generator** | `app/api/teacher/lessons/[lessonId]/generate-questions/route.ts`, `app/actions/teacher/generated-questions.ts` | **Fully implemented** | Generates 5–10 MCQ/short-answer/fill-blank draft exercises from lesson + `getLessonTranscript`. |
| **Course Modules & Lesson Editor** | `supabase/migrations/20261119170000_course_modules_schema_and_backfill.sql`, `app/actions/teacher/modules.ts`, `lessons.ts` | **Fully implemented** | Missing partial AI regeneration actions (simplify, examples, translate `en`/`es`/`ta`, regenerate summary) with preview-before-overwrite. |
| **Document Parsing (PDF / DOCX / TXT / MD)** | `package.json` has `@react-pdf/renderer` (PDF *writer* only); no PDF/DOCX text extractor installed. | **Missing** | Needs safe server-side text extraction for TXT/MD + PDF text streams (with explicit OCR-required error for scanned image PDFs, zero external paid OCR). |
| **Academy Manager ↔ Course Architect** | `academy-manager.ts` creates draft course + lessons + inactive product and links to `/dashboard/teacher/courses/${courseId}`. | **Partially connected** | Can also link directly to `/dashboard/teacher/courses/ai?courseId=${courseId}` so the educator expands the existing draft in Course Architect without duplicating courses. |

---

## 3. Minimal Production-Grade Architecture Proposal (M9-B & M9-C)

1. **Create dedicated branch** `milestone-9/course-architect-intelligence` from `main` (`1fe4f698`).
2. **M9-B (Regression Fixes + Source-Grounded Curriculum & Draft Creation):**
   - Fix `REG-M8-01` (server-side DB exam lock regardless of `contextPage`), `REG-M7-01` (explicit `idempotencyKey`), and `REG-M9-01` (`ta` locale in `CourseArchitectPage` & `CourseArchitectWorkspace`).
   - Add `lib/ai/document-extractor.ts`: safe server-side text extraction for `.txt`, `.md`, and text-based `.pdf` (size/page/character bounded, rejects executables/archives, returns clear `OCR required` error for scanned image-only PDFs, sanitizes extracted text against indirect prompt injection).
   - Extend `app/actions/admin/ai-course.ts` (no duplicate Course Architect!) with `proposeCurriculumBlueprint` (supports topic, audience, difficulty, duration, language `en`/`es`/`ta`, learning objectives, prerequisites, and optional extracted source text) and `createDraftCourseFromBlueprint` (idempotent, creates `courses` + `course_modules` + `lessons` strictly as `draft`).
3. **M9-C (Partial Lesson Regeneration, Multilingual & Academy Manager Integration):**
   - Add `regenerateLessonDraft` action in `app/actions/teacher/lessons.ts` (or `ai-course.ts`) supporting `regenerate_summary`, `simplify`, `add_examples`, `translate` (`en`/`es`/`ta`), and `expand_topic` — returning a preview diff without overwriting educator-authored content until explicitly applied.
   - Add **Expand in Course Architect →** link (`/dashboard/teacher/courses/ai?courseId=${courseId}`) in `CampaignStudio` after Academy Manager creates a draft course.

---

## 4. Recommendation for M9-B: **CONDITIONAL GO**
- **Condition:** Proceed with **M9-B** on branch `milestone-9/course-architect-intelligence` **only after your explicit approval**.
