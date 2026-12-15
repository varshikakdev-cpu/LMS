# HOTTN V1.0 — Operational Checklist & Issue Register

**Baseline:** `V1.0.0` (`main` `929c0a02`, live production `8755de590deacd7429b09c013e15c554beeaeadf` at https://hottn.com/)  
**Authoritative Closure:** [HOTTN_V1_FINAL_CLOSURE_REPORT.md](./HOTTN_V1_FINAL_CLOSURE_REPORT.md)  
**Policy:** Strict V1.0 feature freeze. Only operational closure, bug fixes, security, reliability, and UAT.

---

## Summary Status Table

| ID | Severity | Area | Status |
| :--- | :---: | :--- | :--- |
| **OPS-01** | **P0** | Credential Security (Exposed Keys Rotation) | **CONFIGURATION BLOCKED** (Procedure Ready; Awaiting Founder Rotation) |
| **OPS-02** | **P0** | Resend Webhook Genuine Signing Secret | **CONFIGURATION BLOCKED** (Placeholder `<PASTE_REAL_WHSEC>` on VPS) |
| **OPS-03** | **P0** | Razorpay INR Payment Readiness | **CONFIGURATION BLOCKED** (Code Verified; Keys Not Configured) |
| **OPS-04** | **P1** | Onboarding Cron Runtime Wrapper | **PARTIALLY VERIFIED** (Local Wrapper & Unit Tests `VERIFIED`; VPS Install Pending) |
| **OPS-05** | **P1** | Authenticated E2E & Pilot Customer UAT | **DEFERRED** (Pending Seeded Staging Creds & Pilot Academy) |
| **OPS-06** | **P2** | VPS Node 22 LTS & Staged Deployment | **PARTIALLY VERIFIED** (Node v24 Local Compatibility `VERIFIED`; VPS Upgrade Pending) |
| **OPS-07** | **P2** | Cloud Schema Diff (`npm run verify:cloud`) | **CONFIGURATION BLOCKED** (Read-Only Script Verified; `SUPABASE_ACCESS_TOKEN` Unset) |
| **OPS-08** | **P3** | Nginx Duplicate Security Headers | **PARTIALLY VERIFIED** (Fix Already in `scripts/setup-vps-nginx.sh`; Needs Root Execution) |

---

## Detailed Issue Records

### OPS-01 (P0) — Credential Security & Controlled Rotation
- **Current Status:** `CONFIGURATION BLOCKED`
- **Root Cause:** `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, and `CHALLENGE_IP_HASH_SECRET` appeared in earlier terminal screenshots; `CRON_SECRET` was expanded in crontab.
- **Implemented Correction:** Prepared non-disruptive rotation plan preserving `AI_KEYS_ENCRYPTION_KEYS`, `AI_KEYS_ACTIVE_VERSION`, and `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`. Confirmed rotating `SUPABASE_SERVICE_ROLE_KEY` does not invalidate user JWT sessions (as long as JWT signing secret is untouched).
- **Verification Evidence:** `.env.local` locked at `chmod 600` with `0` duplicate keys.
- **Remaining External Dependencies:** Founder rotation in Supabase Dashboard, Resend Dashboard, and VPS `.env.local` + `pm2 restart hottn-lms --update-env`.
- **Rollback Procedure:** Keep previous keys active only briefly during cutover; if an updated key fails, restore prior valid key in `.env.local` and run `pm2 restart hottn-lms --update-env`.

### OPS-02 (P0) — Resend Webhook Genuine Signing Secret
- **Current Status:** `CONFIGURATION BLOCKED`
- **Root Cause:** `RESEND_WEBHOOK_SECRET` on VPS holds placeholder `<PASTE_REAL_WHSEC>`.
- **Implemented Correction:** Existing webhook handler (`app/api/webhooks/resend/route.ts`) and suppression/unsubscribe logic verified by unit tests (`milestone12-resend-webhooks-and-consent.test.ts`, `milestone12-1-operational-closure.test.ts`).
- **Verification Evidence:** `POST https://hottn.com/api/webhooks/resend` (unsigned) returns `401`.
- **Remaining External Dependencies:** Founder sets genuine `whsec_...` from Resend Dashboard → Webhooks (`https://hottn.com/api/webhooks/resend`, events: `email.delivered`, `email.bounced`, `email.complained`), then verify one genuine signed test event.
- **Rollback Procedure:** Restore prior `.env.local` entry and `pm2 restart hottn-lms --update-env`.

### OPS-03 (P0) — Razorpay INR Payment Readiness
- **Current Status:** `CONFIGURATION BLOCKED`
- **Root Cause:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not yet configured on VPS.
- **Implemented Correction:** Existing Razorpay adapter & checkout routes (`app/api/payments/razorpay/create-order/route.ts`) verified to fail closed (`503`) when unconfigured and enforce auth + rate limits. Stripe remains deferred unless commercially required.
- **Verification Evidence:** Static & unit payment tests pass.
- **Remaining External Dependencies:** Founder configures Razorpay test-mode keys first, runs full test checkout lifecycle, then activates live keys with explicit approval.
- **Rollback Procedure:** Remove/revert Razorpay env keys and run `pm2 restart hottn-lms --update-env` (returns endpoint cleanly to `503` fail-closed).

### OPS-04 (P1) — Cron Runtime Hardening
- **Current Status:** `PARTIALLY VERIFIED`
- **Root Cause:** Existing crontab expanded `${SECRET}` at install time instead of reading `.env.local` at execution time.
- **Implemented Correction:** Created `scripts/run-onboarding-cron.sh` (atomic lockdir overlap guard, `--connect-timeout 10 --max-time 30`, runtime `CRON_SECRET` read from `ENV_FILE`, non-PII status logging) and `tests/unit/ops-04-cron-wrapper.test.ts`.
- **Verification Evidence:** `npx vitest run tests/unit/ops-04-cron-wrapper.test.ts` passed **2 / 2** tests; `GET https://hottn.com/api/cron/onboarding-drip` unauthenticated returns `401`.
- **Remaining External Dependencies:** Deploy `scripts/run-onboarding-cron.sh` to VPS (`chmod 700`), update crontab to invoke it every 15 minutes, rotate `CRON_SECRET`, and verify one synthetic `200` run.
- **Rollback Procedure:** Restore previous crontab line via `crontab -e`.

### OPS-05 (P1) — Authenticated E2E & Pilot Customer UAT
- **Current Status:** `DEFERRED`
- **Root Cause:** Seeded staging credentials and pilot academy UAT have not yet been executed.
- **Implemented Correction:** All M1–M24 features verified via 413 unit/guard test files (5,368 tests) and public HTTP `200` probes.
- **Verification Evidence:** `npm run test:unit` (413/413 files) + live public checks.
- **Remaining External Dependencies:** Run authenticated Playwright suite against isolated test org and complete 1 real pilot academy UAT walkthrough.
- **Rollback Procedure:** N/A (read/test verification).

### OPS-06 (P2) — Infrastructure Reliability (Node 22 LTS & Staged Deploy)
- **Current Status:** `PARTIALLY VERIFIED`
- **Root Cause:** VPS runs Node 20 and in-place `rsync` + `pm2 start`.
- **Implemented Correction:** Audited `ecosystem.config.cjs` and `scripts/deploy-staged.sh` (staged build + `STRICT_BUILD_META=1` + rollback directory support).
- **Verification Evidence:** Full repo (`tsc`, `eslint`, `vitest`) verified locally on **Node `v24.21.0`** with zero errors.
- **Remaining External Dependencies:** Upgrade VPS Node.js to 22 LTS (`nvm` or NodeSource) + `npm rebuild` for native bindings, and adopt `scripts/deploy-staged.sh`.
- **Rollback Procedure:** Switch PM2 back to previous Node interpreter / previous staged release directory.

### OPS-07 (P2) — Cloud Schema Verification (`npm run verify:cloud`)
- **Current Status:** `CONFIGURATION BLOCKED`
- **Root Cause:** `SUPABASE_ACCESS_TOKEN` is not set in local/CI environment.
- **Implemented Correction:** Audited `scripts/verify-cloud-schema.ts`: confirmed strictly read-only (`SELECT` via Supabase Management API), zero destructive queries.
- **Verification Evidence:** Code inspection + `tests/unit/migration-versions.test.ts` passed.
- **Remaining External Dependencies:** Run `SUPABASE_ACCESS_TOKEN=sbp_... npm run verify:cloud` in operator/CI shell.
- **Rollback Procedure:** N/A (read-only).

### OPS-08 (P3) — Nginx Duplicate Security Headers
- **Current Status:** `PARTIALLY VERIFIED`
- **Root Cause:** Both Nginx and `next.config.ts` emit `Referrer-Policy`, `X-Frame-Options`, and `X-Content-Type-Options`. `scripts/setup-vps-nginx.sh` already removes the Nginx duplicates, but previously failed due to `sudo` permissions for user `hottn`.
- **Implemented Correction:** Confirmed `scripts/setup-vps-nginx.sh` backs up `/etc/nginx/sites-enabled/hottn.com.conf`, removes only those 3 duplicate headers (keeping Next.js headers intact), runs `nginx -t`, and reloads Nginx.
- **Verification Evidence:** Live `curl -sSI https://hottn.com/en` confirmed duplicate headers.
- **Remaining External Dependencies:** Root/sudo execution of `bash scripts/setup-vps-nginx.sh` on VPS.
- **Rollback Procedure:** Restore timestamped backup `/etc/nginx/sites-enabled/hottn.com.conf.bak.<ts>`, run `nginx -t && systemctl reload nginx`.

---

## Consolidated Founder Action Checklist (VPS / External Dashboards)

1. **Rotate Exposed Keys (`OPS-01`) & Set Resend Secret (`OPS-02`):**
   - Rotate `SUPABASE_SERVICE_ROLE_KEY` (Supabase Dashboard → Settings → API; do **not** rotate JWT secret).
   - Rotate `RESEND_API_KEY` (Resend Dashboard → API Keys) and copy genuine `RESEND_WEBHOOK_SECRET` (`whsec_...`) from Resend Dashboard → Webhooks.
   - Generate new `CHALLENGE_IP_HASH_SECRET` and `CRON_SECRET` (`openssl rand -hex 32`).
   - Update `/home/hottn/htdocs/hottn.com/.env.local` (leave `AI_KEYS_ENCRYPTION_KEYS`, `AI_KEYS_ACTIVE_VERSION`, and `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` untouched), verify `chmod 600`, and run `pm2 restart hottn-lms --update-env`.
2. **Install Hardened Cron Wrapper (`OPS-04`):**
   - Deploy `scripts/run-onboarding-cron.sh` to `/home/hottn/htdocs/hottn.com/scripts/run-onboarding-cron.sh` (`chmod 700`), and set crontab to:
     `*/15 * * * * /home/hottn/htdocs/hottn.com/scripts/run-onboarding-cron.sh`
3. **Configure Razorpay Test Keys (`OPS-03`):**
   - Add `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`, verify test checkout end-to-end, then switch to `rzp_live_...` with founder approval.
4. **VPS Root Maintenance (`OPS-06`, `OPS-08`) & Cloud Check (`OPS-07`):**
   - As `root`: upgrade Node.js to **22 LTS** and run `bash /home/hottn/htdocs/hottn.com/scripts/setup-vps-nginx.sh`.
   - Run `SUPABASE_ACCESS_TOKEN=sbp_... npm run verify:cloud`.
5. **Pilot UAT (`OPS-05`):**
   - Complete one end-to-end walkthrough on a test/pilot academy before opening public paid onboarding.

---

## Final Commercial Acceptance Decision

**Decision: `CONDITIONAL GO`**  
- **Beta / Soft Launch:** Approved.  
- **Paid Commercial Launch:** Held until **`OPS-01`**, **`OPS-02`**, **`OPS-03`**, and **`OPS-04`** (VPS install) are closed with live verification evidence.
