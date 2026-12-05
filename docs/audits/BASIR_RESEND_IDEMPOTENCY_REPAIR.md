# BASIR-RESEND-IDEMPOTENCY-REPAIR-01
## Crash-Safe Email Delivery and Stable Report Download Tokens

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `b2b091b29495d213a16d788b0aebd5ef17e044e3`  
**Date:** 2026-12-05

---

## 1. Original Failure Scenario

In `b2b091b29495d213a16d788b0aebd5ef17e044e3`, `deliverReportEmail()` called `resend.emails.send(payload)` without Resend's native `{ idempotencyKey }` option, and generated a fresh random `downloadToken` on every call when attachments exceeded `15 MB`.

If a worker crashed after Resend accepted the email and before PostgreSQL committed `emailStatus = 'ACCEPTED'`, `emailStatus` remained `'SENDING'`, and `recoverPendingPublicAssessments()` would re-enqueue `send-email` — causing a duplicate email.

---

## 2. Corrected Architecture & Idempotency Lifecycle

1. **Pre-Send Claim & Persistence ([public-assessment-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-assessment-service.ts)):**
   - Before calling Resend, `deliverReportEmail()` atomically claims the delivery via `prisma.publicAssessmentRequest.updateMany(...)`, setting `emailStatus = 'SENDING'`, `emailIdempotencyKey`, `emailIdempotencyCreatedAt`, and `emailDeliveryAttempt`.
2. **Native Resend `Idempotency-Key`:**
   - Calls `resend.emails.send(payload, { idempotencyKey: activeIdempotencyKey })` using Resend SDK v4's `CreateEmailRequestOptions.idempotencyKey`.
3. **Automatic Retries & Crash Recovery:**
   - Within the 23-hour conservative retention window (`RESEND_IDEMPOTENCY_WINDOW_MS`), automatic retries and `SENDING` crash recovery reuse the **exact same** `emailIdempotencyKey`, `downloadToken`, and HTML payload.
   - Completed PDF/Excel files are reused from disk without regenerating reports or rerunning scans.
4. **Post-Send Conditional Update:**
   - `ACCEPTED` / `FAILED` updates use `where: { id, emailStatus: { notIn: ['DELIVERED', 'BOUNCED'] } }` so stale workers never downgrade terminal webhook states.

---

## 3. Database Changes

- **Schema ([schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma)) & Migration ([migration.sql](file:///d:/Waheed/RaawiX/apps/scanner/prisma/migrations/20261205140000_resend_idempotency_repair/migration.sql)):**
  - Added `RECONCILIATION_REQUIRED` to `EmailDeliveryStatus`.
  - Added `downloadTokenEncrypted` (`TEXT`), `emailIdempotencyKey` (`TEXT UNIQUE`), `emailIdempotencyCreatedAt` (`TIMESTAMP(3)`), and `emailDeliveryAttempt` (`INTEGER NOT NULL DEFAULT 0`) to `PublicAssessmentRequest`.
  - Non-destructive: historical rows are left with `NULL` keys (never fabricated).

---

## 4. Download-Token Persistence & Security

- When combined PDF + Excel size exceeds `maxAttachmentBytes` (`15 MB`), the 32-byte random `downloadToken` is generated once per logical attempt, stored as both `downloadTokenHash` (SHA-256 for public lookup) and `downloadTokenEncrypted` (AES-256-GCM using a key derived from `config.jwtSecret || config.apiKey`) before calling Resend.
- Automatic retries decrypt and reuse the exact same token and expiry; manual resends generate a fresh token and expiry.

---

## 5. Manual Resend vs. Automatic Retry

- **Automatic Retry:** Reuses `emailIdempotencyKey` + `downloadTokenEncrypted` within 23h; skips if already `ACCEPTED` or `DELIVERED`.
- **Manual Resend:** Requires `pdfStatus === 'READY' && excelStatus === 'READY'`, blocks `BOUNCED` recipients (`HTTP 409`), generates a new `emailIdempotencyKey` (`...-att-${nextAttempt}-...`) and fresh download token if oversized, and records `MANUAL_RESEND_REQUESTED` + `EMAIL_SUBMITTED` with the authenticated staff actor's `actorId` and `actorLabel`.

---

## 6. 24-Hour Idempotency Window & Limitations

- If a request is stuck in `SENDING` and `nowMs - emailIdempotencyCreatedAt > 23h` (`RESEND_IDEMPOTENCY_WINDOW_MS`), automatic recovery refuses to blindly resend; it transitions conditionally to `emailStatus = 'RECONCILIATION_REQUIRED'` and emits `EMAIL_RECONCILIATION_REQUIRED` for explicit staff review in `/public-assessments`.
- **Provider Limitation:** Resend retains idempotency keys for 24 hours; after 24 hours, provider-side deduplication is no longer guaranteed, which is why automatic sending stops at 23 hours.

---

## 7. Concurrency Protection

- Conditional `prisma.publicAssessmentRequest.updateMany` checks `emailStatus` and previous `emailIdempotencyKey` so two concurrent workers cannot initiate conflicting logical sends (`count === 0` returns `HTTP 409`).

---

## 8. Test Results & Build Verification

- `pnpm --filter @raawi-x/scanner exec prisma generate` — exited `0`.
- `pnpm --filter @raawi-x/scanner build` — exited `0`.
- `pnpm --filter @raawi-x/scanner exec vitest run src/services/resend-idempotency-repair.test.ts src/services/public-assessment-reliability.test.ts src/services/public-assessment-service.test.ts src/api/widget-package-resolver.test.ts src/api/scan-context-separation.test.ts` — **5 test files passed, 31 tests passed** (`8` new test blocks covering all 14 required cases in [resend-idempotency-repair.test.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/resend-idempotency-repair.test.ts)).

---

## 9. Migration & Deployment Requirements

1. Backup PostgreSQL.
2. Run `pnpm --filter @raawi-x/scanner exec prisma migrate deploy` (applies `20261205140000_resend_idempotency_repair` and any prior pending migrations).
3. Redeploy `@raawi-x/scanner` (API + BullMQ worker) in Coolify.

## 10. Exact Changed Files

- `apps/scanner/prisma/schema.prisma`
- `apps/scanner/prisma/migrations/20261205140000_resend_idempotency_repair/migration.sql`
- `apps/scanner/src/services/public-assessment-service.ts`
- `apps/scanner/src/services/resend-idempotency-repair.test.ts`
- `docs/audits/BASIR_RESEND_IDEMPOTENCY_REPAIR.md`
