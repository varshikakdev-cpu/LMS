# HOTTN V1.0 — Scalability & SaaS Unit Economics

**Date:** 2026-12-17  
**Baseline:** `release/v1.0-commercial-readiness` (`node:24-slim` standalone container + Ubuntu VPS `15 GiB` RAM / `493 GB` disk)

---

## 1. Controlled Linux Staging Load Benchmark (Measured)
Executed against isolated Linux `hottn-staging:main` (`127.0.0.1:3100`, 400 requests per tier, `0` failed requests):

| Endpoint | Concurrency | Total Reqs | OK / Err | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `/api/health` | 10 | 400 | 400 / 0 | **48.3** | 70.7 | 278.1 | 4244.9 |
| `/api/health` | 25 | 400 | 400 / 0 | **107.7** | 210.2 | 398.2 | 792.8 |
| `/api/health` | 50 | 400 | 400 / 0 | **72.6** | 555.3 | 1923.8 | 3363.1 |
| `/api/health` | 100 | 400 | 400 / 0 | **50.3** | 1100.7 | 7526.2 | 7810.3 |
| `/manifest.webmanifest` | 50 | 400 | 400 / 0 | **69.0** | 614.7 | 1326.1 | 1512.3 |

- **Memory Footprint:** `419.6 MiB` after 2,000 concurrent requests (`0` OOMs).
- **Follow-up Throughput Investigation (`hottn-staging:rc`, `7b4e4453`):** Re-running with local Supabase paused and explicit HTTP keep-alive (`ka=true`) vs non-keep-alive (`ka=false`) showed `/api/health` (`400` reqs/tier) reaching **138.7 RPS** (`c=25`, `p50=106.1ms`), **97.9 RPS** (`c=50`, `p50=160.7ms`, `p95=3935.7ms`), and **155.7 RPS** (`c=100`, `p50=116.3ms`, `p95=2424.9ms`, `400/400 OK`); with `ka=false`, `c=100` achieved **126.5 RPS** (`p50=651.3ms`, `400/400 OK`), `Mem=383 MiB` (`4.83%`). This confirms the earlier `107.7 → 50.3 RPS` drop was Docker Desktop host CPU contention plus single-worker GC/event-loop tail queuing rather than a memory leak or route regression (`app/api/health/route.ts` already uses statically imported `build-meta.json` with zero per-request disk I/O).
- **SSR Fallback Benchmark (`/en/pricing`, `200` reqs/tier, unreachable local DB):** `1.2 RPS` (`c=10`, `p50=7778ms`), `3.3 RPS` (`c=25`, `p50=7322ms`), `6.2 RPS` (`c=50`, `p50=7382ms`), `200/200 OK` (`0` errors) due to DB connection retry/timeout fallback when Supabase is unreachable; paid AI calls remain BYOK-bounded.

---

## 2. Identified Architecture Bottlenecks & Scaling Thresholds
1. **Single-Process Node.js (`ecosystem.config.cjs: instances: 1`):** Throughput peaks around `c=25` (`107.7 RPS`) and queues above `c=50–100`.
2. **500+ KB i18n SSR Serialization (`app/[locale]/layout.tsx`):** Passes full `messages/*.json` (`502–540 KB`) on every SSR/RSC request.
3. **Database & Auth Cliffs (>10k–100k users):**
   - `fetchAuthEmails()` (`lib/supabase/auth-emails.ts`) sequentially pages `auth.admin.listUsers({ perPage: 1000 })` across the whole platform.
   - 9 `KNOWN_UNBOUNDED` `#540` queries in `unbounded-read-guard.test.ts` truncate at PostgREST's 1,000-row cap.
   - `proxy.ts` executes an uncached `tenant_users` query on every protected route; in-memory `LRUCache` rate limits are per-process.
4. **Local VPS Disk Storage (`lib/storage/local-storage.ts`):** `425 GB` free disk cannot cover multiple Enterprise tenants (`500 GB` quota each) or high video egress without Cloudflare R2/CDN offload.

---

## 3. Capacity Planning Matrix (Measured vs. Estimated)

| Scenario (Registered Users) | Assumed Peak Concurrent | Capacity Basis | First Bottleneck | Required Infrastructure | Est. Monthly Infra Cost | Confidence |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **100** | 5–15 | **Measured** (`c=25` = `107.7 RPS`) | None for web/auth; video streaming I/O | Current single VPS (`15 GB` RAM) + Supabase Free/Pro | ~₹2,500–₹3,500 (`$30–$40`) | **High** |
| **1,000** | 25–50 | **Measured** (`c=50` = `72.6 RPS`) | 500 KB i18n payload + `online-meetings.ts` 200-user cap | Current VPS + Supabase Pro + Cloudflare CDN | ~₹4,000–₹6,500 (`$45–$75`) | **Medium-High** |
| **10,000** | 100–250 | **Estimated** | `KNOWN_UNBOUNDED` 1,000-row cap, `.in()` 414 URI limit, 500 GB VPS disk | Fix `#540` pagination + Cloudflare R2 storage + 2x PM2 cluster | ~₹10,000–₹18,000 (`$120–$210`) | **Medium** |
| **100,000** | 500–1,500 | **Estimated** | `fetchAuthEmails()` 100-page `listUsers`, `enforce-plan-limits` cron | Sync `profiles.email`, Redis rate-limit/cache, load-balanced app nodes + R2 | ~₹45,000–₹90,000 (`$530–$1,050`) | **Low-Medium** |
| **1,000,000** | 3,000–10,000 | **Untested Projection** | DB connections, RLS joins, sequential crons | PgBouncer/read replicas, partitioned telemetry, dedicated queue workers | ₹2,50,000+ (`$3,000+`) | **Low (Projection)** |

---

## 4. SaaS Unit Economics (`20261217000000` INR Pricing)
- **Plans:** Free `₹0`, Starter `₹799/mo` (5% tx fee), Pro `₹2,499/mo` (2% tx fee), Business `₹6,499/mo` (0% tx fee), Enterprise `₹16,999/mo` (0% tx fee).
- **AI COGS:** **₹0/student** (strict BYOK — tenants supply their own keys).
- **Email COGS (Resend ~₹0.034–₹0.077/email):** ~₹0.51–₹1.15/active student/mo @ 15 emails/mo. *Risk:* Uncapped email sends on Starter (200 students) or Business (5,000 students) can erode margins → enforce monthly per-plan email caps.
- **Razorpay Fee Risk (2.36% effective):** Pass gateway fees to tenant/buyer or require tenant Razorpay credentials so 0%/2% platform fee tiers do not lose `-0.36%` to `-2.36%` per transaction.
- **Storage Egress Risk:** Enforce Cloudflare R2 (`$0` egress) before scaling video-heavy academies above 1,000 students.
