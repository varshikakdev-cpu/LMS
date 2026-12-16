# HOTTN V1.0 — AI Capability & Quality Audit

**Audit Date:** 2026-12-16  
**Scope:** All 10 AI & Learning Intelligence modules in `/Users/apple/Documents/vr1/makt-lms`  
**Important Clarification:** **AI Presentation / Video Studio (`M18`) generates slide decks and narrator scripts only — it does NOT render MP4 or video files.**

---

## 1. AI Capability Matrix

| Capability | Implementation | Real AI vs Template Fallback | Grounding & Hallucination Controls | Languages (`en`/`ta`/`es`) | Exam-Lock, Cost & Privacy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Aristotle AI Tutor (Current)** | `app/api/aristotle/tutor/route.ts` | **Real AI** (`createTenantAi`). Fails closed unless `MAKT_ARISTOTLE_OFFLINE_SIMULATION === 'true'`. | RAG + published lesson chunks (`fallbackChunks`). | `en`, `ta`, `es` via `locale` → `buildModePromptDirective`. | `aiChatLimiter`, `checkAiChatUsage`, `evaluateAiGovernancePolicy`, **exam-lock enforced** (`authorizeAristotleMode`). |
| **Aristotle Chat (Legacy)** | `app/api/chat/aristotle/route.ts` | **Real AI** (`streamText`). | Course structure, lessons, exercises, progress, last 5 summaries. | **No `locale` param** in `bodySchema`. | **GAP (P1):** Missing `authorizeAristotleMode` exam-lock and `SECRET_REQUEST_PATTERNS` filter. |
| **AI Course Architect** | `app/api/chat/course-architect/route.ts`, `lib/ai/course-architect-prompt.ts` | **Real AI** (`streamText` + MCP tools). Fails closed. | Calls `lms_get_course_content`, `lms_get_lesson`, `lms_get_exercise`, `lms_get_exam`. | Full `en`, `es`, `ta`. | Teacher/Admin gate, `jwtTenantId` check, `toolApproval` signing, draft-only creation. |
| **AI Academy Manager** | `app/actions/admin/academy-manager.ts` | **Real AI + Template Fallback** (`aiPowered: boolean`). | Grounded in topic, audience, duration, `priceInr`, `schoolName`. | **English only** (no `locale` param). | Admin-only, `checkCourseLimit()`, durable idempotency, draft course + `inactive` product. |
| **AI Lesson & Exam Generation** | `ai-curriculum.ts`, `ai-course.ts`, `generate-questions/route.ts`, `exam-grading.ts`, `lesson-task/route.ts` | **Real AI** (fails closed). | PDF/MD/TXT sanitized via `sanitizeRetrievedChunkText`; lesson transcript & editor content. | `en`/`es`/`ta` in `ai-curriculum.ts`; `getLocale()` in `exam-grading.ts`; none in `generate-questions`/`lesson-task`. | `aiGenerationLimiter` (5–10/hr), `aiChatLimiter`, draft-only persistence. |
| **Adaptive Learning Intelligence** | `app/actions/student/adaptive-learning.ts`, `lib/learning/adaptive-engine.ts` | **Deterministic Engine (No AI calls, $0 cost)**. | Grounded strictly in `enrollments`, `lessons`, `lesson_completions`, `exam_submissions`, `exercise_evaluations`. | Static English notes. | Student-scoped; ungraded `score: null` never treated as failed. |
| **AI Career Assistance** | `app/actions/student/career.ts`, `career-client.tsx` | **Link-out to Aristotle** (`/dashboard/student/ai-assistant?prompt=...`). No dedicated AI endpoint. | `targetRole`, `skills`, verified `certificates`. | English prompt templates. | `placementOptIn` privacy respected. |
| **AI Voice Tutor** | `lib/ai/voice-speech.ts`, `aristotle-voice-controls.tsx`, `app/api/reto/realtime/token/route.ts` | **2 paths:** (1) M17 Aristotle Voice uses **browser Web Speech API** (`SpeechRecognition` + `speechSynthesis`, $0); (2) Reto Voice uses **Real AI** OpenAI Realtime WebRTC. | M17 sanitizes Markdown/URLs/code blocks (`MAX_SPEECH_CHARS = 1800`). | M17: `en-US`, `ta-IN`, `es-ES`; Reto: `target_language`. | M17 inherits Aristotle exam-lock; Reto enforces `voice_exercises` plan feature + hourly limit. |
| **AI Presentation / Video Studio** | `app/actions/teacher/ai-presentation.ts`, `lib/ai/presentation-deck.ts` | **Real AI + Template Fallback** (`aiGenerated: boolean`). | Optional `sourceText` sanitized via `sanitizeRetrievedChunkText`. | `en`, `es`, `ta` (fallback is English). | Teacher/Admin role checked (**GAP P1:** missing `author_id` check for teachers); **no MP4 video rendering** (slides + scripts + browser speech rehearsal only). |
| **AI Marketing & Education BI** | `app/actions/admin/marketing-ai.ts`, `business-intelligence.ts` | **Real AI + Template Fallback** (`aiGenerated: boolean`). | Marketing: school/topic/offer; BI: verified JSON metrics only. | **English only** (no `locale` param). | Admin-only; BI input Zod-validated. |

---

## 2. AI Limitations & Cost Summary
- **BYOK Architecture:** Every AI provider call routes through `createTenantAi` / `withTenantAi` (school-supplied API keys encrypted at rest with `AI_KEYS_ENCRYPTION_KEYS`), keeping platform LLM operating cost near **$0**.
- **Key Limitations:**
  1. Legacy `/api/chat/aristotle` lacks exam-lock enforcement (`P1`).
  2. M18 Presentation Studio does not render downloadable MP4 video (`P2`).
  3. Academy Manager, Marketing AI, Education BI, and Adaptive Study Plan notes lack `ta`/`es` localization (`P3`).
  4. Live AI response latency/output quality on `hottn.com` was not tested end-to-end because no live tenant BYOK AI key was exercised in this read-only audit (`NOT TESTED` for live LLM latency).
