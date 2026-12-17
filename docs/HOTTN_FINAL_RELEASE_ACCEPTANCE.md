# HOTTN V1.0 — Final Release Acceptance

**Date:** 2026-12-17  
**Release Candidate Branch:** `release/v1.0-commercial-readiness` (branched from `main` `8d4bfff4`)  
**Live Production Baseline:** `https://hottn.com/` (`8755de590deacd7429b09c013e15c554beeaeadf`)

---

## 1. Final Release Readiness Decisions
- **`PRODUCT FUNCTIONALITY`:** **PASS** (`13 WORKING`, `11 PARTIALLY WORKING`, `0 BROKEN`, `0 UI ONLY`, `1 NOT TESTED` `F-022`)
- **`SECURITY`:** **PASS** (`exam-answer-key-rls` `10/10`, Aristotle prod fail-closed guard, unsigned webhook `401`s; VPS `OPS-01` cutover pending)
- **`CUSTOMER WORKFLOWS`:** **PASS** (`81/81` Playwright acceptance tests across all 11 suites; pilot UAT `OPS-05` pending)
- **`AI CAPABILITY`:** **PASS (DETERMINISTIC)** (BYOK, micro-USD budget, server-side `exam_attempts` exam-lock, `/api/chat/aristotle` locale/provider/model governance parity, `proposeAcademyBlueprint` language forwarding, and M18 script-only honesty verified; live paid-key test remains configuration-dependent)
- **`PERFORMANCE`:** **PARTIAL** (`155.7 RPS` @ `c=100` `ka=true`, `0` errors, `383 MiB` RAM on `hottn-staging:rc` `/api/health`; `/en/pricing` DB-unreachable SSR fallback `6.2 RPS` @ `c=50`; 500 KB i18n payload optimization deferred post-V1.0)
- **`SCALABILITY`:** **ESTIMATED CAPACITY** (Verified up to `c=100` HTTP health; >10k–1M user projections documented in `HOTTN_SCALABILITY_AND_UNIT_ECONOMICS.md`)
- **`MARKETING READINESS`:** **PASS** (`hreflang` `ta`/`x-default`, `Organization` JSON-LD, duplicate `<title>`, footer locale links & M18 copy fixed; `DEF-008`/`DEF-015` limitations disclosed)
- **`ONBOARDING READINESS`:** **PASS** (`/create-school` → `OnboardingChecklist` → WhatsApp `joinUrl` verified)
- **`STAGING ACCEPTANCE`:** **PASS** (`hottn-staging:rc` `7b4e4453` Linux `node:24-slim` 22/22 stages; `/api/health` exact `commitSha`, `/en`/`/en/pricing`/`/ta`/`/en/auth/login` `200`, `/api/chat/aristotle` `401`, `/api/payments/razorpay/create-order` `503` fail-closed; PG15 PostgREST `platform_plans.plan_id` + `slug` verified `200`)
- **`SAFE FOR PRODUCTION`:** **NO** *(pending `OPS-01`–`OPS-03` & `OPS-06`–`OPS-08`)*
- **`READY FOR REAL CUSTOMER PILOT`:** **NO** *(becomes **YES** immediately after `OPS-01`, `OPS-02`, `OPS-03` sandbox, and `OPS-06` staged deploy of this branch)*
- **`READY FOR PAID COMMERCIAL LAUNCH`:** **NO-GO** *(pending `OPS-01`–`OPS-03`, `OPS-05` pilot UAT, and founder live-payment sign-off)*

---

## 2. Exact Remaining Founder Actions (Consolidated Checklist)
1. **Fix corrupted/legacy VPS `.env.local` keys (`OPS-01`, `OPS-02`, `OPS-03`):**
   - Replace corrupted `read -s` values (`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) and legacy `eyJ...` `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY` with genuine `sb_publishable_...`, `sb_secret_...`, `re_...`, `rzp_test_...`, and distinct `RAZORPAY_WEBHOOK_SECRET`. Auto-rotate `CRON_SECRET` and `CHALLENGE_IP_HASH_SECRET` (do **not** touch `AI_KEYS_ENCRYPTION_KEYS` or `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`).
   - Only **after** verifying `https://hottn.com/` works with `sb_publishable_` + `sb_secret_`, click **Disable legacy API keys** in Supabase Dashboard.
2. **Verify external webhooks & sandbox payment (`OPS-02`, `OPS-03`):**
   - Trigger 1 genuine signed test event in Resend Dashboard → Webhooks (`200 OK`).
   - Execute 1 Razorpay sandbox checkout → enrollment → invoice → refund E2E in an isolated test academy. Keep live payments disabled until explicit founder sign-off.
3. **Staged Production Deployment & Rollback (`OPS-06`–`OPS-08`):**
   - Merge `release/v1.0-commercial-readiness` → `main` after review.
   - Run `bash scripts/deploy-staged.sh remote-deploy hottn@138.252.201.176` (builds with `nvm` Node `v24.23.0` + `STRICT_BUILD_META=1`, verifies `commitSha`, retains `KEEP_RELEASES=3`).
   - Rollback anytime: `ssh hottn@138.252.201.176 "cd /home/hottn/htdocs/hottn.com && bash scripts/deploy-staged.sh rollback"`.
   - Run `SUPABASE_ACCESS_TOKEN=sbp_... npm run verify:cloud` (`OPS-07`) and `sudo bash scripts/setup-vps-nginx.sh` (`OPS-08`), then execute `OPS-05` 5–10 academy pilot UAT.
