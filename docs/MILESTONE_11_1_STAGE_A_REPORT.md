# HOTTN — Milestone 11.1 (M11.1-A): Production Reliability & Commercial Readiness Audit

**Stage:** M11.1-A (Read-Only Discovery & Issue Register — zero application code or migrations modified)  
**Verified Baseline:** `main` at `f7493c91`, Node.js `v24.21.0` (local), npm `11.19.0`, Next.js `16.4.6`  
**Production:** `https://hottn.com/` (`GET /api/health` returns `{"ok":true,"service":"hottn-lms","deploymentId":null}`)  
**Date:** 2026-12-14

---

## 1. Issue Register (P0–P2)

| ID | Area | Severity | Verified Evidence | Proposed M11.1-B Remediation |
|---|---|---|---|---|
| **REL-111-01** | `"use server"` Build Gate (`app/actions/admin/landing-pages.ts:570`) | **P1** | `export const unpublishLandingPage = deactivateLandingPage` is a non-function export in a `"use server"` file, which causes Turbopack production builds to fail if imported by a Client Component. | Convert `unpublishLandingPage` to `export async function unpublishLandingPage(...)` and add a unit guard test scanning all `"use server"` files for non-function exports. |
| **REL-111-02** | Deployment Identity (`lib/build/deployment-id.ts`, `/api/health`) | **P1** | `resolveDeploymentId()` reads `NEXT_DEPLOYMENT_ID ?? SENTRY_RELEASE`, which is unset on the VPS (`deploymentId: null` in production). | Generate build-time metadata (`lib/build/build-meta.json` or build script) capturing commit SHA, build timestamp, and package version into the compiled artifact without relying on `.git` at runtime. |
| **REL-111-03** | Staged Deployment & Standalone Alignment (`ecosystem.config.cjs`, `next.config.ts`) | **P1** | `next.config.ts` sets `output: 'standalone'`, while `ecosystem.config.cjs` runs `next start -p 3010` (causing PM2 stderr warning), and `rsync` + `npm run build` mutates the live directory in-place. | Provide a reproducible staged-release + rollback script (`scripts/deploy-staged.sh`) with release directories, symlink switch, and pre/post `/api/health` verification (for review before VPS use). |
| **CMP-111-01** | Campaign Marketing Authorization (`app/actions/admin/campaign-delivery.ts`) | **P1** | `resolveSegmentContacts()` treats non-archived `education_leads` and `enrollments` as eligible for promotional email without explicit marketing opt-in (`marketing_opt_in`), risking unsolicited promotional emails. | Require explicit marketing authorization/opt-in for promotional campaigns (separate from transactional educational emails) and exclude contacts lacking consent by default. |
| **CMP-111-02** | Unsubscribe `GET` Mutation (`app/api/marketing/unsubscribe/route.ts`) | **P1** | `GET /api/marketing/unsubscribe?token=...` mutates opt-out state directly on `GET`, which email security scanners / link pre-fetchers can trigger unintentionally. | Render a confirmation page on `GET` and perform the opt-out mutation on `POST` (plus RFC 8058 `List-Unsubscribe-Post: List-Unsubscribe=One-Click`). |
| **CMP-111-03** | Concurrent JSONB Read-Modify-Write (`tenant_settings`) | **P1** | `campaign_unsubscribes` and `campaign_delivery_logs` read-modify-write JSONB arrays in `tenant_settings`, which can lose updates under concurrent unsubscribes or simultaneous campaign runs. | Move to atomic per-record persistence (e.g., per-email opt-out key or dedicated `campaign_unsubscribes` / `campaign_deliveries` table) so concurrent updates never overwrite each other. |
| **PAY-111-01** | Razorpay External Configuration (`.env.local` / VPS) | **P1 (External Blocker)** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are `MISSING` in `.env.local` (while Stripe + Resend are `SET`). | Record as external commercial blocker for INR Razorpay checkout until test/live keys are provisioned; verify Stripe & Manual test-mode checkout flows in M11.1-C. |
| **RUN-111-01** | VPS Node.js Runtime (`<= 20` vs `22`/`24` LTS) | **P2** | VPS PM2 logs show `@supabase/supabase-js` Node.js `<= 20` deprecation warning, while local dev runs Node.js `v24.21.0`. | Recommend upgrading VPS Node.js runtime to Node `22` LTS in an isolated check before M11.1-D. |

---

## 2. Verified Security Controls (Confirmed Healthy)
- **Dev-only routes locked in production:** `/api/seed-test-data` returns `403` when `NODE_ENV === 'production'`; `/api/dev/simulator` returns `404` (`isPaymentSimulatorAllowed()`); `/api/marketplace/checkout/simulate` returns `403`.
- **Production headers:** `hottn.com` serves `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy` (duplicate header pairs come from CloudPanel Nginx + `next.config.ts` both setting them; neither weakens security).

---

## 3. Recommendation for M11.1-B: **CONDITIONAL GO**
- **Condition:** Proceed with **M11.1-B** on branch `milestone-11-1/production-commercial-readiness` only after your explicit approval to fix `REL-111-01`–`03` and `CMP-111-01`–`03`.
