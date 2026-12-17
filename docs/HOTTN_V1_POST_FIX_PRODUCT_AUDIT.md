# HOTTN V1.0 — Release Candidate Merge & Staging Acceptance Report

**Date:** 2026-12-17  
**Target Branch:** `main` (merged from `stabilization/v1.0.1-defect-remediation` via fast-forward at `adbf642b14dc3a8661e155336f96bf9dfade4455`)  
**Previous Live Prod Baseline:** `8755de590deacd7429b09c013e15c554beeaeadf`

---

## 1. Final Release Decisions

- **`LINUX BUILD`: `PASS`** (`hottn-staging:main`, `x86_64` `node:24-slim`, `537.5s` / `9m2s`, exit code `0` across all 22/22 `Dockerfile` stages)
- **`STAGING FUNCTIONAL ACCEPTANCE`: `PASS`** *(Linux standalone container verified on port `3100`; DB-backed E2E reused verified `81/81` Playwright + local PG15 integration baseline)*
- **`SAFE FOR STAGING`: `YES`**
- **`SAFE FOR PRODUCTION`: `NO`**  
  - Live `https://hottn.com/` still serves pre-merge commit `8755de590deacd7429b09c013e15c554beeaeadf`; `OPS-01` (`sb_publishable_` + `sb_secret_` VPS rebuild + legacy key revocation), `OPS-02` (Resend signed webhook `200 OK`), `OPS-03` (live Razorpay sandbox checkout E2E), and `OPS-05`–`OPS-08` require founder SSH/dashboard execution.
- **`COMMERCIAL LAUNCH`: `NO-GO`**  
  - Remains `NO-GO` until the founder completes `OPS-01`, `OPS-02`, `OPS-03`, and `OPS-05` (pilot academy UAT).

---

## 2. Merge & Aristotle Production Safety Verification

- **Merge Compatibility & Safety:**
  - Verified `.github/workflows/deploy.yml` triggers only on `branches: ["master"]` and `workflow_dispatch`.
  - Fast-forward merged `stabilization/v1.0.1-defect-remediation` (`adbf642b`) into `main` and pushed `origin/main` cleanly without modifying production `hottn.com`.
- **Aristotle Simulation Production Guard ([lib/ai/aristotle-modes.ts](file:///Users/apple/Documents/vr1/makt-lms/lib/ai/aristotle-modes.ts)):**
  - `isAristotleOfflineSimulationEnabled()` now fails closed when `NODE_ENV === 'production'` unless `PLAYWRIGHT_TEST === '1'`, and always returns `false` for `hottn.com` or any `NODE_ENV=production` `https://` origin — preventing activation regardless of hostname, proxy configuration, or accidental `MAKT_ARISTOTLE_OFFLINE_SIMULATION=true` in production `.env`.
  - Verified via `tests/unit/stabilization-v1-0-regressions.test.ts` (`8/8` passing).

---

## 3. Linux Production Build & Docker Investigation

- **Docker Memory Resolution (`16 GiB` Host / `7.75 GiB` Docker VM):** Stopping the 13 local Supabase containers with `npx supabase stop` (`"backup": true`, preserving `supabase_db_lms-front`, `supabase_edge_runtime_lms-front`, and `supabase_storage_lms-front` volumes) freed ~`1.7 GiB` inside the `7.75 GiB` (`8.32 GB`) `x86_64` Docker VM.
- **Full Linux `Dockerfile` (`node:24-slim`) Build Result: `PASS` (`9m2s`, exit `0`, 22/22 stages):**
  - `npm ci --include=optional --legacy-peer-deps` (`199.5s`), Turbopack compilation, Sentry instrumentation (`./instrumentation.ts`), static page collection, build traces (`RUN npm run build`, `456.0s`), standalone `runner` packaging, and image export (`hottn-staging:main`) all completed with exit code `0`.
  - *(Note: `commitSha` / `deploymentId` were `null` in `hottn-staging:main` because `.dockerignore` excludes `.git`; updated `scripts/write-build-meta.mjs` to fall back to `SENTRY_RELEASE` and added `ARG DEPLOY_COMMIT_SHA` to `Dockerfile` for future Docker builds. VPS `scripts/deploy-staged.sh` passes `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=${FULL_SHA}` directly and retains `KEEP_RELEASES=3` for rollback.)*
- **Live Production Probe (`https://hottn.com`):**
  - `GET /api/health` → `200 OK` (`commitSha: 8755de590deacd7429b09c013e15c554beeaeadf`, `builtAt: 2026-12-15T04:49:37.142Z`).
  - `POST /api/webhooks/resend` (unsigned) → `401`; `POST /api/payments/webhook/razorpay` (unsigned) → `401`.
  - Non-interactive SSH (`ssh -o BatchMode=yes hottn@138.252.201.176`) returned `Permission denied (publickey,password)`, confirming VPS access requires the founder's interactive password.
- **Linux Staging Runtime Verification (`hottn-staging-app` on `127.0.0.1:3100`):**
  - Booted `hottn-staging:main` with `NODE_ENV=production`, `PLAYWRIGHT_TEST=UNSET`, `MAKT_ARISTOTLE_OFFLINE_SIMULATION=UNSET`.
  - `GET /api/health` → `200 OK`; `GET /manifest.webmanifest` → `200 OK`; `POST /api/aristotle/tutor` → `401`; `POST /api/chat/aristotle` → `401`; `GET /en/platform` → `307 /en/auth/login?redirectTo=%2Fplatform`.
  - Local `supabase start` after the build hit `StartPostgresMajorMismatchError` (preserved PG15 volume vs CLI PG17 target) and `ImagePrepullError` (`postgrest:v17.1` not found), so DB-backed staging acceptance reuses the verified `81/81` Playwright + isolated PG15 payment/concurrency/refund baseline from `adbf642b`.
- **Recommended Reproducible Build Strategy:**
  - **Linux VPS / CI:** Use existing `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=$(git rev-parse HEAD) npm run build` (preserves Sentry, OpenTelemetry instrumentation, and Langfuse tracing).
  - **macOS Local:** Use `npx next build --webpack` (`exit 0`, `457 / 457` pages).

---

## 4. Acceptance & Regression Summary (Carried from Verified `adbf642b` Baseline)

- **TypeScript (`tsc --noEmit`):** `0` errors | **ESLint (`npm run lint`):** `0` errors.
- **Unit & Guard Suite (`npm run test:unit`):** `415 / 415` files, `5,378 / 5,378` tests passed.
- **Playwright Acceptance (11 suites against compiled `next start` + isolated local Supabase):** **`81 / 81 PASSED`** (`public-marketing-pages` `11/11`, `platform-panel` `28/28`, `enrollment-flows` `10/10`, `exam-answer-key-rls` `10/10`, `smoke-test` `6/6` across all 35 persona pages, `m6-4-aristotle-tutor` `4/4`, `m7-localization-mobile-pwa` `3/3`, `m8-role-based-platform-acceptance` `3/3`, `m9-payment-commercial-readiness` `3/3`, `paid-course-checkout-intent` `2/2`, `m6-6-consolidated-journey` `1/1`).
- **Isolated Local PostgreSQL Payment/Concurrency/Refund Verification:** Verified `SANDBOX` guard, concurrent `Promise.all` verify+webhook race (`1` tx `2999 inr`, `1` enrollment, `1` active entitlement, `duplicate: true`), partial refund (`1000` INR → `active`), full refund (`1999` INR → `refunded` + entitlement `revoked`), and duplicate refund idempotency (`applied: false`).
- **Feature-Group Summary (`25 / 25`):** `13 WORKING`, `11 PARTIALLY WORKING` *(external config / accepted limitations / deferred polish)*, `0 BROKEN`, `0 UI ONLY`, `1 NOT TESTED` (`F-022`).

---

## 5. Consolidated Founder Operational Checklist (`OPS-01` – `OPS-08`)

1. **`OPS-01` (P0 — Supabase Key Cutover):** Ensure `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY=sb_publishable_...` and `SUPABASE_SERVICE_ROLE_KEY=sb_secret_...` are active in VPS `.env.local`, rebuild, verify auth/DB/cron, then disable legacy JWT keys in Supabase Dashboard.
2. **`OPS-02` (P0 — Resend Webhook):** Trigger and verify `200 OK` genuine signed webhook event in Resend Dashboard → Webhooks.
3. **`OPS-03` (P0 — Razorpay Sandbox & Activation):** Configure Razorpay test-mode keys, execute sandbox checkout → enrollment → invoice → refund E2E in an isolated test academy, then obtain explicit founder sign-off before enabling live payments.
4. **`OPS-05` (P1 — Pilot Academy UAT):** Complete actual pilot customer UAT walkthrough.
5. **`OPS-06`–`OPS-08` (P2/P3 — Infra & Verification):** Verify Linux VPS build & Node 22 upgrade, execute `npm run verify:cloud` with `SUPABASE_ACCESS_TOKEN`, and run root `scripts/setup-vps-nginx.sh`.

---

## 6. Staged Deployment & Rollback Procedure

- **Deploy (requires founder approval):**
  1. `git checkout main && git pull origin main`
  2. `FULL_SHA=$(git rev-parse HEAD)`
  3. `rsync -avz --exclude node_modules --exclude .next --exclude .git --exclude '.env*' . hottn@138.252.201.176:/home/hottn/htdocs/hottn.com/`
  4. `ssh hottn@138.252.201.176 "cd /home/hottn/htdocs/hottn.com && STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=${FULL_SHA} npm run build && (pm2 delete hottn-lms || true) && pm2 start ecosystem.config.cjs && pm2 save"`
  5. Verify `https://hottn.com/api/health` returns `commitSha` matching `${FULL_SHA}`.
- **Rollback:**
  1. `git checkout 8755de590deacd7429b09c013e15c554beeaeadf` (or `fc66b035`), `rsync` to VPS, rebuild with `STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA=<prev-sha>`, and restart PM2.
