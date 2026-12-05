# BASIR-PUBLIC-ASSESSMENT-RELIABILITY-HARDENING-01
## Reliability, Queue Fairness, SSRF & Resend Webhook Hardening

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Baseline Commit:** `8270a16e89aa04a55fe0fd5a4611d94be92cc972`  
**Date:** 2026-12-05

---

## 1. Critical Fix: Durable Report & Email Processing (Replacing `setImmediate`)

- **Finding:** `PublicAssessmentService.handleScanLifecycleTransition(scanId, 'completed')` previously scheduled report generation and email delivery via `setImmediate(...)`. A scanner API/worker restart during PDF/Excel generation or Resend delivery would silently drop pending work.
- **Remediation ([public-assessment-queue.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/queue/public-assessment-queue.ts), [scan-worker.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/queue/scan-worker.ts), [public-assessment-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-assessment-service.ts)):**
  - Introduced a dedicated durable BullMQ queue `basir-public-assessment-queue` with two separate stages:
    1. `generate-reports` (`jobId: reports:${requestId}`, 3 attempts, exponential backoff 5s). Preserves partial success (`pdfStatus === 'READY'` is skipped on retry if `excelStatus === 'FAILED'`, and vice versa; never reruns the scan).
    2. `send-email` (`jobId: email:${requestId}`, 3 attempts, exponential backoff 10s). Checks DB `emailStatus` idempotently so duplicate jobs never send duplicate emails; never regenerates reports or reruns the scan.
  - Added `recoverPendingPublicAssessments()` on worker boot to sweep PostgreSQL for requests stuck in `GENERATING_REPORTS` or `READY_TO_SEND` (`emailStatus IN ('PENDING', 'SENDING', 'RETRY_REQUESTED')`) and re-enqueue them deterministically.

---

## 2. Public Queue Fairness, Priority & Backpressure

- **Configured & Effective Concurrency:**
  - Scan worker (`createWorker()` in [scan-worker.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/queue/scan-worker.ts)): `concurrency: config.maxConcurrentScans || 2` (`MAX_CONCURRENT_SCANS` defaults to `5` in `config.ts`). Global worker replicas and concurrency were **not** increased.
  - Post-processing worker (`createPublicAssessmentWorker()`): `concurrency: 2` (runs PDF/Excel/Resend off the scan worker).
- **BullMQ Priority Fairness ([scan-queue.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/queue/scan-queue.ts)):**
  - `ENTITY_PROPERTY` scans → `priority: 1` (highest)
  - `USER_DASHBOARD` `ON_THE_FLY` scans → `priority: 5`
  - `PUBLIC_ASSESSMENT` scans → `priority: 10` (lowest — cannot starve registered partner scans)
- **Backpressure:** `submitRequest()` checks active `PUBLIC_ASSESSMENT` requests (`RECEIVED`, `QUEUED`, `SCANNING`) against `config.publicAssessment.maxActiveQueue` (default `20`), returning `HTTP 429` when saturated.

---

## 3. SSRF, Browser Security & Optional Turnstile Protection

- **Verified Protections:**
  - [ssrf.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/security/ssrf.ts) blocks private/reserved IPv4 (`0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` metadata, `172.16.0.0/12`, `192.168.0.0/16`, etc.), IPv6 (`::1`, `::`, `::ffff:0:0/96`, `fc00::/7`, `fe80::/10`, `64:ff9b::/96`), and resolves DNS prior to navigation.
  - [page-capture.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/page-capture.ts#L226) and [bfs-crawler.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/bfs-crawler.ts#L316) intercept **all** browser subresources and redirects (`page.route('**/*', ...)` + `checkRedirectSafety`).
- **Server-Verified Turnstile Support:**
  - Added `verifyTurnstileToken()` in [public-assessment-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-assessment-service.ts) using server-side `TURNSTILE_SECRET_KEY` (`config.publicAssessment.turnstileSecretKey`). Zero secrets are placed in the frontend.

---

## 4. Resend Reliability & Webhook State Machine

- **Supported Events:** `email.sent` (`EMAIL_PROVIDER_SENT`), `email.delivered` (`EMAIL_DELIVERED`), `email.bounced` (`EMAIL_BOUNCED`), `email.complained` (`EMAIL_COMPLAINED` → `BOUNCED`), `email.delivery_delayed` (`EMAIL_DELAYED`), `email.failed` (`EMAIL_FAILED`).
- **Out-of-Order & Duplicate Protection:**
  - Deduplicated by `svixId`.
  - Terminal states (`DELIVERED`, `BOUNCED`) are protected against regression from out-of-order `email.delivery_delayed` or `email.failed` events (`ignoredStateRegression: true` recorded in audit log).
- **Bounce / Complaint Protection:**
  - `deliverReportEmail()` rejects repeated sends to `BOUNCED` recipients (`HTTP 409`) to protect sender reputation.
  - Every `EMAIL_SUBMITTED` audit event retains `resendMessageId` alongside `PublicAssessmentRequest.resendMessageId`.

---

## 5. Automated Test Results

- `pnpm --filter @raawi-x/scanner build` — exited `0`.
- `pnpm --filter @raawi-x/scanner exec vitest run src/services/public-assessment-reliability.test.ts src/services/public-assessment-service.test.ts src/api/widget-package-resolver.test.ts src/api/scan-context-separation.test.ts` — **4 test files passed, 23 tests passed**:
  - `public-assessment-reliability.test.ts` (`6` tests): restart recovery, partial PDF/Excel preservation without scan/PDF rerun, duplicate send suppression & bounced recipient blocking, queue priority & `429` backpressure, out-of-order & `email.complained` webhooks, and IPv4/IPv6/metadata SSRF blocking.
  - `public-assessment-service.test.ts` (`6` tests)
  - `widget-package-resolver.test.ts` (`6` tests)
  - `scan-context-separation.test.ts` (`5` tests)

---

## 6. Deployment Requirements & Ordering

- **No deployment or DB mutation occurred** during this mission.
- **Migration Order (note: `20261205000000_scan_context_separation` may already be deployed):**
  1. Backup DB.
  2. Run `pnpm --filter @raawi-x/scanner exec prisma migrate deploy` (idempotently applies any pending migration, including `20261205120000_public_assessment_portal`).
  3. Redeploy `@raawi-x/scanner` (API + BullMQ worker) and `@raawi-x/report-ui`.
  4. Optional bot protection: set `TURNSTILE_SECRET_KEY` on `@raawi-x/scanner` if enabling Cloudflare Turnstile.
