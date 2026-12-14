# HOTTN — Milestone 12.1 Final Operational Closure & Commercial Acceptance Report

**Branch:** `milestone-12-1/operational-closure`  
**Base Main Commit:** `96b9b8c8`  
**Production URL:** `https://hottn.com/`  
**Date:** 2026-12-14  

---

## 1. Capability Classification Matrix

| Capability | Status | Evidence |
|---|---|---|
| **TypeScript & Unit Test Suite** | **VERIFIED** | `tsc -p tsconfig.app.json --noEmit` (`0` errors); `npm run test:unit` (`405/405` files, `5,345/5,345` tests passed). |
| **Deployment Identity Mechanism (`REL-121-01`)** | **VERIFIED** | `scripts/write-build-meta.mjs` requires explicit 40-char `DEPLOY_COMMIT_SHA` (or clean `git rev-parse HEAD`), never reuses stale `build-meta.json`, rejects dirty/unidentified strict builds, and passes `milestone12-1-operational-closure.test.ts`. |
| **Staged Deployment & Rollback Script (`REL-121-02`)** | **IMPLEMENTED BUT UNVERIFIED (VPS)** | `scripts/deploy-staged.sh` passes `bash -n`, enforces clean tree + `tsc` + `DEPLOY_COMMIT_SHA`, preserves shared `.env.local` and `shared/uploads`, and verifies `/api/health` post-switch; awaits live VPS run after approval. |
| **Resend Webhook Signature, Ordering & Auto-Suppression (`CMP-121-01`)** | **VERIFIED (Unit) / CONFIGURATION BLOCKED (Live VPS)** | Unit tests verify Svix HMAC + 300s replay window, monotonic status precedence (`complained` > `bounced` > `delivered` > `sent`), hard-bounce suppression, and `403` on untrusted `campaign_id` tenant tags. Live `POST https://hottn.com/api/webhooks/resend` returns `503` because `RESEND_WEBHOOK_SECRET` is not yet set in VPS `.env.local`. |
| **Marketing Opt-In Consent & Scanner-Safe Unsubscribe** | **VERIFIED** | `POST /api/leads` records `camp_consent_<sha256>` only when `marketingOptIn === true`; `GET /api/marketing/unsubscribe` renders confirmation without mutating; `POST` records atomic `camp_unsub_<sha256>`. |
| **Stripe & Manual Payment Orchestration** | **VERIFIED (Config Present) / IMPLEMENTED BUT UNVERIFIED (Live E2E)** | `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are `SET` in `.env.local`; full test-mode E2E checkout journey awaits staging/test-mode Playwright execution. |
| **Razorpay INR Checkout (`PAY-121-01`)** | **CONFIGURATION BLOCKED** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are `MISSING` in `.env.local`. |
| **VPS Node.js 22 LTS Upgrade (`RUN-121-01`)** | **IMPLEMENTED BUT UNVERIFIED (VPS)** | Local `v24.21.0` passes all 405 test files; VPS PM2 still runs Node `<= 20` until upgraded on the server. BigInt native binding warning is pure-JS fallback (non-blocking). |
| **Founder 20-Step Acceptance Journey** | **IMPLEMENTED BUT UNVERIFIED (Live E2E)** | Individual modules verified via unit tests and live public/auth smoke checks (`GET /en`, `/en/pricing`, `/en/courses`, `/api/health`, `/api/dev/simulator` `404`); full 20-step authenticated E2E run against a synthetic org remains to be executed in staging. |

---

## 2. Exact Single-Command Deployment & Rollback Procedure

### Deploy from Clean Local Git Checkout
```bash
cd /Users/apple/Documents/vr1/makt-lms
bash scripts/deploy-staged.sh remote-deploy hottn@138.252.201.176
```
What it enforces automatically:
1. Rejects dirty working trees (`git status --porcelain`).
2. Captures full 40-char `DEPLOY_COMMIT_SHA` (`git rev-parse HEAD`).
3. Runs `./node_modules/.bin/tsc -p tsconfig.app.json --noEmit`.
4. Syncs source to `/home/hottn/htdocs/hottn.com/` and builds inside an isolated `releases/<timestamp>-<sha>` directory with `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=<sha>`.
5. Symlinks shared `.env.local` and `shared/uploads`, switches `current`, reloads PM2, and verifies `GET http://127.0.0.1:3010/api/health` returns `"commitSha":"<40-char-sha>"` — rolling back automatically if health verification fails.

### Manual Rollback on VPS
```bash
ssh hottn@138.252.201.176 "cd /home/hottn/htdocs/hottn.com && bash scripts/deploy-staged.sh rollback"
```

---

## 3. External Configuration Blockers
1. **`RESEND_WEBHOOK_SECRET`:** Add `whsec_...` from Resend Dashboard → Webhooks (`https://hottn.com/api/webhooks/resend`) to `/home/hottn/htdocs/hottn.com/.env.local` on the VPS.
2. **Razorpay Credentials:** Provision `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` before enabling automated INR Razorpay checkout.
3. **VPS Node.js 22 LTS:** Upgrade Node.js on the VPS (`nvm install 22 && nvm alias default 22 && pm2 update`) to clear `@supabase/supabase-js` Node `<= 20` deprecation warnings.

---

## 4. Commercial Launch Recommendation

**Recommendation:** **CONDITIONAL GO**
- **Safe to onboard today:** Free/Starter/Manual-payment academies, Stripe checkout (once test-mode E2E is confirmed), Course Architect, Page Architect, Education CRM, and Aristotle AI Tutor.
- **Blocked until external config:** Automated INR Razorpay checkout (needs Razorpay keys) and live Resend delivery/bounce webhook updates (needs `RESEND_WEBHOOK_SECRET` on VPS).
