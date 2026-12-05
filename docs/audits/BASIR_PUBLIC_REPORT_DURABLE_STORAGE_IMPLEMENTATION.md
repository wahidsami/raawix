# BASIR-PUBLIC-REPORT-DURABLE-STORAGE-01
## Persistent PDF/Excel Storage and Existing Request Recovery

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Date:** 2026-12-05  
**Incident Request:** `BASIR-PUB-ED45C346` (`dd382242-241a-4c0c-a1fb-2c7a00f25955`, `scan_1796436156299_5w7cmtr`)

---

## 1. Exact Original Root Cause

1. **Ephemeral Container Filesystem (No Persistent Volume):**
   - `apps/scanner/Dockerfile` runs the API and BullMQ workers in a container with `WORKDIR /app/apps/scanner` and **no `VOLUME`** directive for `output/`. `infra/docker-compose.yml` only defines `postgres_data` and `redis_data`.
   - `PublicAssessmentService.generateReportsForRequest()` wrote PDF and Excel files to local relative path `output/<scanId>/public-reports/basir-assessment-<requestCode>-<locale>.{pdf,xlsx}` (`config.outputDir = './output'`) and committed `pdfStatus = 'READY'` / `excelStatus = 'READY'` to PostgreSQL.
   - Container redeployment/restart wiped `./output` while PostgreSQL retained `READY` status and `pdfPath` / `excelPath`, causing `ENOENT: no such file or directory, open output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.pdf` on every email delivery and download attempt.
2. **Retention Cleanup Exposure:**
   - `retentionManager.cleanupOldScans()` (`apps/scanner/src/utils/retention.ts`) deletes `output/<scanId>` directories after `SCAN_RETENTION_DAYS` (7 days) while `PublicAssessmentRequest.scan` has `onDelete: SetNull`, leaving orphaned `READY` paths.
3. **Unverified DB-Trusting Lifecycle:**
   - `generateReportsForRequest()` trusted `pdfStatus === 'READY' && !!pdfPath` without verifying artifact existence, and `deliverReportEmail()` / download endpoints unconditionally called `readFile(request.pdfPath)`.

---

## 2. Storage Architecture Before & After

| Aspect | Before | After |
|---|---|---|
| **Storage Backend** | Ephemeral local container disk (`./output/<scanId>/public-reports/`) | Durable PostgreSQL table `PublicAssessmentReportArtifact` (`BYTEA`, `sha256`, `sizeBytes`, `objectKey`) |
| **Container Restart / Redeploy** | Files wiped → `ENOENT` | Artifacts persist in PostgreSQL across restarts & redeployments |
| **Multi-Replica Access** | Isolated per container filesystem | Shared across all API and worker replicas |
| **Object Key** | Relative path `output/...` | Deterministic, collision-safe key: `public-assessments/<requestId>/<scanId>/basir-assessment-<requestCode>-<locale>.<pdf\|xlsx>` |
| **Upload Verification** | None | Mandatory post-upload `retrieveVerifiedArtifact()` (length, SHA-256, `%PDF-` / `PK` magic bytes) before marking `READY` |

---

## 3. Storage Provider & Configuration

- **Provider:** PostgreSQL `PublicAssessmentReportArtifact` via [public-report-storage.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-report-storage.ts).
- **Why PostgreSQL:** No object-storage SDK (`@aws-sdk/client-s3`, R2, MinIO) or shared volume existed in the repository. Reusing the existing Coolify PostgreSQL database provides immediate cross-replica durability, private-by-default binary storage, and **zero new external credentials or Coolify environment variables**.

---

## 4. Report Lifecycle Changes

1. **PDF:** Generate buffer → upload to `PublicAssessmentReportArtifact` → read back & verify SHA-256 + `%PDF-` header → mark `pdfStatus = 'READY'` (`pdfPath = objectKey`, `pdfSizeBytes`, `pdfGeneratedAt`).
2. **Excel:** Generate buffer → upload to `PublicAssessmentReportArtifact` → read back & verify SHA-256 + `PK` header → mark `excelStatus = 'READY'` (`excelPath = objectKey`, `excelSizeBytes`, `excelGeneratedAt`).
3. **Isolation:** If PDF succeeds and Excel fails, PDF remains `READY` in DB and durable storage; retry regenerates only Excel.
4. **Failure Classifications:** Errors are classified as `REPORT_GENERATION_FAILED`, `REPORT_STORAGE_FAILED`, `REPORT_RETRIEVAL_FAILED`, or `EMAIL_DELIVERY_FAILED` and surfaced in [PublicAssessmentsPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/PublicAssessmentsPage.tsx) (`en.json` & `ar.json`).

---

## 5. Worker-to-Worker & Email Retrieval Verification

- `deliverReportEmail()` in [public-assessment-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-assessment-service.ts) retrieves **both** PDF and Excel from `publicReportStorage.retrieveVerifiedArtifact(...)` and verifies:
  - Both belong to `request.id` and the same `request.scanId`.
  - Byte length matches `pdfSizeBytes` / `excelSizeBytes`, SHA-256 matches, and magic headers are valid.
- If either artifact is missing or invalid:
  - Marks the missing artifact(s) `FAILED` with `[REPORT_RETRIEVAL_FAILED]`.
  - Records `REPORT_RETRIEVAL_FAILED` audit event.
  - **Does NOT** increment `emailDeliveryAttempt`, **does NOT** rotate `emailIdempotencyKey`, **does NOT** call Resend, and **does NOT** send incomplete reports.

---

## 6. Existing Request Recovery (`BASIR-PUB-ED45C346`)

- **Worker Startup Recovery:** `recoverPendingPublicAssessments()` in [public-assessment-queue.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/queue/public-assessment-queue.ts) inspects `GENERATING_REPORTS`, `READY_TO_SEND`, and completed-scan `FAILED` requests whose durable artifacts are missing (or failed with `ENOENT` / `REPORT_RETRIEVAL_FAILED` / `REPORT_STORAGE_FAILED`) and enqueues `generate-reports`.
- **On-Demand Download Recovery:** `getReportArtifactForDownload()` in `public-assessment-service.ts` automatically regenerates missing artifacts from the existing completed scan (`scan_1796436156299_5w7cmtr`) if a staff member or 7-day expiring link requests an artifact before startup sweep finishes.
- **Admin Retry:** `POST /api/admin/public-assessments/:id/retry-reports` regenerates only missing/invalid artifacts and enqueues email delivery once both are `READY`.
- Existing scan results, `requestCode` (`BASIR-PUB-ED45C346`), and audit history are preserved without rerunning `scan_1796436156299_5w7cmtr`.

---

## 7. Resend Integration Compatibility

- Preserves `BASIR-RESEND-IDEMPOTENCY-REPAIR-01`: stable `emailIdempotencyKey` and 24-hour window, encrypted/hashed 7-day expiring download token for oversized reports (`> 15 MB`), and `{ idempotencyKey }` passed to `resend.emails.send()`.

---

## 8. Security & Access Controls

- Artifacts are stored privately in PostgreSQL with **no** permanent public storage URLs.
- Dashboard downloads (`GET /api/admin/public-assessments/:id/reports/:format`) remain protected by `requireAuth` and return `Cache-Control: private, no-store`.
- Public downloads (`GET /api/public/assessments/download/:token?format=pdf|excel`) remain protected by SHA-256 token hash lookup and 7-day `downloadTokenExpiresAt` enforcement, returning `Cache-Control: private, no-store`.

---

## 9. Migration Requirements

- **Additive Prisma Migration:** `apps/scanner/prisma/migrations/20261205120000_public_report_durable_storage/migration.sql`
  - Creates `"public"."PublicAssessmentReportArtifact"` with `BYTEA` `content`, `sha256`, `sizeBytes`, `objectKey` (`UNIQUE`), `(requestId, format)` (`UNIQUE`), `scanId` index, and `ON DELETE CASCADE` foreign key to `PublicAssessmentRequest(id)`.
- Run `npx prisma migrate deploy` (or container startup migration) on deployment.

---

## 10. Automated Test Results

- `@raawi-x/scanner` build (`tsc -b && copy-static-assets.mjs`): exited `0`.
- `@raawi-x/scanner` Vitest (`7` files, `42` tests): `42` passed (`0` failed, `0` skipped):
  - `src/services/public-report-durable-storage.test.ts` (`9` tests covering all 14 durability, lifecycle, recovery, idempotency, and security scenarios)
  - `src/queue/public-assessment-queue.test.ts` (`2` tests)
  - `src/services/public-assessment-reliability.test.ts` (`6` tests)
  - `src/services/public-assessment-service.test.ts` (`6` tests)
  - `src/services/resend-idempotency-repair.test.ts` (`8` tests)
  - `src/api/widget-package-resolver.test.ts` (`6` tests)
  - `src/api/scan-context-separation.test.ts` (`5` tests)
- `@raawi-x/report-ui` `tsc --noEmit` & `vite build`: exited `0`.
- EN/AR locale parity check: `1242` EN keys === `1242` AR keys (`0` missing).

---

## 11. Deployment & Rollback Strategy

- **Deployment:**
  1. Deploy `@raawi-x/scanner` (API + Worker) and `@raawi-x/report-ui` from `feature/semantic-core`.
  2. Ensure `prisma migrate deploy` applies `20261205120000_public_report_durable_storage`.
  3. On worker boot, `recoverPendingPublicAssessments()` automatically regenerates `BASIR-PUB-ED45C346` PDF & Excel from `scan_1796436156299_5w7cmtr`, persists them in `PublicAssessmentReportArtifact`, and delivers the email via Resend.
- **Rollback Strategy:**
  - Because the migration is purely additive (`CREATE TABLE "PublicAssessmentReportArtifact"`), rolling back application code to the previous commit does not break existing tables; no destructive schema changes are introduced.

---

## 12. Changed Files

1. `apps/scanner/prisma/schema.prisma`
2. `apps/scanner/prisma/migrations/20261205120000_public_report_durable_storage/migration.sql`
3. `apps/scanner/src/services/public-report-storage.ts`
4. `apps/scanner/src/services/public-assessment-service.ts`
5. `apps/scanner/src/api/public-assessment.ts`
6. `apps/scanner/src/api/public-assessment-admin.ts`
7. `apps/scanner/src/queue/public-assessment-queue.ts`
8. `apps/scanner/src/services/public-report-durable-storage.test.ts`
9. `apps/scanner/src/services/public-assessment-reliability.test.ts`
10. `apps/scanner/src/services/resend-idempotency-repair.test.ts`
11. `apps/report-ui/src/pages/PublicAssessmentsPage.tsx`
12. `apps/report-ui/src/i18n/locales/en.json`
13. `apps/report-ui/src/i18n/locales/ar.json`
14. `docs/audits/BASIR_PUBLIC_REPORT_DURABLE_STORAGE_IMPLEMENTATION.md`
