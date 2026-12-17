# HOTTN V1.0 — Go-To-Market & Pilot Academy Plan

**Date:** 2026-12-17  
**Target Release:** `V1.0.0` (`release/v1.0-commercial-readiness`)

---

## 1. Initial Customer Segment & Positioning
- **Target ICP:** Tech-literate independent educators, coding/AI bootcamps, and niche skill academies in India (and emerging markets) selling web/PWA cohorts (`₹1,500–₹15,000`).
- **Positioning:** *"The AI-Native LMS with Zero Annual Lock-In — Built for Modern Skill Academies & Coding/Exam Educators."*
- **Core Differentiators:** Monthly INR pricing (`₹799–₹2,499/mo` vs. `₹25k–₹50k/yr` lock-ins on Graphy/Classplus), exam-locked BYOK Aristotle AI tutor, AI auto-grading, coding exercises, gamification (XP/streaks/store), and Tamil/English/Spanish support.
- **Disclosed Accepted Limitations:** Marketplace multi-item paid cart checkout (`DEF-008`, gated with clear notice; direct course/plan checkout is the supported paid path) and M18 Presentation Studio (`DEF-015`, outputs slides + narrated scripts/Web Speech rehearsal, not MP4 video export).

---

## 2. Shortest Onboarding Path (< 10 Minutes to First Value)
1. **Min 0–2 (`/create-school`):** Sign up / Google OAuth → School name, slug, country → lands on subdomain `/dashboard/admin`.
2. **Min 2–6 (`OnboardingChecklist` Step 1):** Open `/dashboard/admin/courses/new` → use `QuickProductCreate` (free or manual-payment course) or `AiCourseGenerator` (if BYOK configured) → publish 1 course + 1 lesson.
3. **Min 6–10 (Step 2):** Share `joinUrl` via one-click Copy / `Share on WhatsApp` → test student joins via `/join-school` and opens the first published lesson.

---

## 3. Pilot Academy UAT Programme (5–10 Academies, 2 Weeks)
*(Proposed initial validation target — zero fabricated participants.)*
- **Targets:** 5–10 consenting academies, 10–20 teachers, 50–100 students across `en` / `ta` / `es`.
- **Exit Criteria:**
  - 100% complete `/create-school` → subdomain `/dashboard/admin` without auth errors.
  - Each academy publishes ≥1 course (≥2 lessons + 1 quiz/exercise) and measures time-to-first-published-course.
  - Each academy enrolls ≥5 test/pilot students via `/join-school` and verifies 1 lesson + 1 exam/certificate + 1 payment workflow (`OPS-03` sandbox or manual).
- **Feedback Loop:** In-app `FeedbackButton` + 15-min exit interviews; P0/P1 defects triage into `V1.0.x` hotfixes.

---

## 4. 30-Day Acquisition & Retention Plan
- **Days 1–7:** Close `OPS-01`–`OPS-03`, deploy `main` to `https://hottn.com/`, submit `/sitemap.xml` (`en`/`ta`/`es` `hreflang` + `Organization` JSON-LD verified), and seed 3 niche demo academies.
- **Days 8–15:** Founder-led concierge outreach (LinkedIn, WhatsApp, educator communities) onboarding 5–10 pilot academies live in 15-minute setup calls.
- **Days 16–23:** Publish 2–3 pilot case notes; replace any remaining LATAM/crypto copy in `messages/en.json` with INR/Razorpay-consistent messaging.
- **Days 24–30:** Public launch highlighting BYOK AI cost control, exam-locked tutoring, and monthly INR pricing; track `create_school` → `course_published` → `first_student_enrolled` activation and Day-14 retention.
