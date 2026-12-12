# HOTTN — Milestone 8 (M8-A): Personal AI Tutor & Learning Intelligence — Discovery & Design

**Stage:** M8-A (Read-Only Discovery & Design — zero application code or migrations modified)  
**Baseline:** `main` at `206feba0`, `398` unit test files (`5,323` tests passed), `tsc -p tsconfig.app.json --noEmit` (`0` errors)  
**Date:** 2026-12-12  

---

## 1. Milestone 7 Regression & Security Gate (`app/actions/admin/academy-manager.ts`)

| Check | Status | Evidence & Finding |
|---|---|---|
| **Admin-only & Active Membership** | **Pass** | `requireAdminContext()` calls `getActiveMemberRole()` (`tenant_users` `status = 'active'`) and throws unless `role === 'admin'`. |
| **Course Limit & Draft-Only Creation** | **Pass** | Calls `checkCourseLimit()` (`limit.canCreate`); inserts `courses.status = 'draft'`, `lessons.status = 'draft'`, `products.status = 'inactive'`. |
| **AI vs Template Badge** | **Pass** | `proposeAcademyBlueprint` returns `aiPowered: true | false`, persisted as `AI Generated` / `Template Fallback` badge in `CampaignStudio`. |
| **Explicit Approval & Idempotency** | **Requires Hardening (M8-B Prerequisite)** | `executeApprovedAcademyBlueprint` validates the payload with Zod, **but does not require an idempotency key or server-signed approval token** from `proposeAcademyBlueprint`, so double-clicks or concurrent POSTs can create duplicate draft courses/products. Also if `products` insert fails after `courses` + `lessons` succeed, it returns partial state without rolling back or surfacing the partial failure clearly. |

---

## 2. Existing AI Tutor (`Aristotle`) Discovery & Classification

HOTTN already has a substantial AI Tutor subsystem (`Aristotle`), **not** a blank slate:

| Component / File | Status | Verified Observation |
|---|---|---|
| **Lesson Player Mount** (`app/[locale]/dashboard/student/courses/[courseId]/layout.tsx`) | **Fully implemented** | Dynamically mounts `<AristotlePanel />` and `<AristotleContextSetter />` across all student course/lesson pages. |
| **Tutor UI & Guided Actions** (`components/aristotle/aristotle-panel.tsx`, `aristotle-tutor-controls.tsx`) | **Implemented; backend disconnected** | Supports modes (`tutor_assistance`, `coding_guidance`, `assessment_feedback`, `course_discovery`), guided actions (`explain_simply`, `give_example`, `break_down`, `next_hint`, `practice_question`, `explain_misconception`, `summarize_lesson`, `related_lesson`), citations, cancel, and retry. |
| **Guarded Tutor API** (`app/api/aristotle/tutor/route.ts` + `use-aristotle-guarded-chat.ts`) | **Broken / Disconnected in Prod** | `useAristotleGuardedChat` calls `POST /api/aristotle/tutor`, which instantiates `FailClosedUnconfiguredAdapter` whenever `MAKT_ARISTOTLE_OFFLINE_SIMULATION !== 'true'` — **it never calls `createTenantAi`**, so live schools with BYOK keys still get `no_key` errors on the main panel! |
| **Legacy Streaming Chat API** (`app/api/chat/aristotle/route.ts`) | **Implemented (unused by `AristotlePanel`)** | Uses `createTenantAi`, `buildAristotlePrompt`, `aristotle_sessions`, and course progress, but is not called by `use-aristotle-guarded-chat.ts`. |
| **Course Grounding & RAG** (`lib/ai/rag/*`, `lib/ai/aristotle-rag-bridge.ts`) | **Partially implemented** | `retrieveCourseKnowledge` + `executeGuardedTutorTurn` + `reserveAiBudget` exist, but `aristotle-rag-bridge.ts` isn't backed by a `TenantAiTutorAdapter`, and direct lesson `content` isn't fetched as fallback context when RAG chunks are empty. |
| **Assessment Integrity** (`lib/ai/aristotle-modes.ts`) | **Implemented (needs exam-page tightening)** | `authorizeAristotleMode` blocks `SECRET_REQUEST_PATTERNS` and blocks `assessment_feedback` on unsubmitted `/exams/\d+` pages; should block **all** exam answer/hint leakage across all modes when `contextPage` matches `/exams/\d+`. |
| **Conversation History & Persistence** (`app/api/aristotle/sessions/route.ts`) | **Partially implemented** | `useAristotleGuardedChat` stores turns only in browser `sessionStorage` (`makt_aristotle_temp_`). `aristotle_sessions` exists in DB, but students cannot list, resume, rename, or delete saved conversations in the UI. |
| **Multilingual (`en`, `es`, `ta`)** (`lib/ai/aristotle-modes.ts`) | **Requires improvement** | `buildModePromptDirective` handles `locale === 'ta'` (Tamil) and defaults to English, but omits explicit `es` (Spanish) instruction. |
| **Teacher Controls** (`components/teacher/aristotle-config.tsx`) | **Implemented** | Configures `enabled`, `persona`, `teaching_approach`, `boundaries`, `interleaving_enabled`, and per-course `model_config` override. |

---

## 3. Minimal Production-Grade Architecture Proposal (No New Infrastructure)

1. **Create a dedicated branch** (`milestone-8/personal-ai-tutor`) from `main` (`206feba0`).
2. **Harden Milestone 7 (`academy-manager.ts`)**: Add a per-blueprint `idempotencyKey` (checked/locked or deduplicated by recent `(tenant_id, title)` / client token) and clean rollback/error reporting if `products` insert fails.
3. **Bridge `createTenantAi` into `TutorModelAdapter` (`lib/ai/rag/tenant-tutor-adapter.ts`)**:
   - Wire `POST /api/aristotle/tutor` to resolve the school's BYOK key via `createTenantAi(tenantId).getModelForFeature('aristotle')` and execute `generateText` with a request timeout + `AbortSignal`, returning a clear `422/424` "AI provider not configured" state when unconfigured (no fake responses).
4. **Course & Lesson Content Grounding (`lib/ai/rag/retrieval.ts` / `aristotle/tutor/route.ts`)**:
   - When `course_ai_tutors.enabled` is true and the student is authorized (`hasCourseAccess`), fetch published `lessons` (`id, title, description, content, sequence`) for the current lesson (parsed from `contextPage`) + RAG chunks if available, and cite `[Lesson N: Title]` (`isSafeCitationUrl`). Never fetch unpublished lessons, private exam answer keys, or other tenants' rows.
5. **Conversation Persistence (`aristotle_sessions` + `aristotle_messages`)**:
   - Extend `/api/aristotle/sessions` (`GET`, `POST`, `PATCH`, `DELETE`) scoped strictly by `(tenant_id, user_id, course_id)` so students can start new conversations, continue previous ones, rename, and delete them.
6. **Practice Questions & Aggregated Learning Signals (M8-C)**:
   - Support structured MCQ / short-answer practice turns inside `AristotlePanel` (explicitly marked `Practice — does not affect official grades`), plus aggregated concept-difficulty counts for teachers without exposing raw private student chats.

---

## 4. Operating Cost & Latency Controls
- Bound lesson context injected per turn (e.g., max `6,000` chars of current lesson content + top `4` RAG chunks), `maxOutputTokens: 900`, `aiChatLimiter` per-user burst rate limit, and atomic `reserveAiBudget` / `settleAiBudget` per tenant.
- Reuse existing `tenant_ai_usage` metering; zero external vector DB or microservice cost.

---

## 5. Recommendation for M8-B: **CONDITIONAL GO**
- **Condition:** Proceed with **M8-B (Milestone 7 idempotency/rollback fix + `TenantAiTutorAdapter` wiring `/api/aristotle/tutor` to `createTenantAi` + current-lesson content grounding + multilingual `en`/`es`/`ta` + conversation history persistence)** on a dedicated `milestone-8/personal-ai-tutor` branch **only after your explicit approval**.
