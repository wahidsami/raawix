# BASIR-PUBLIC-ASSESSMENT-FIRST-LIVE-REQUEST-DIAGNOSIS-01

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Date:** 2026-12-05  
**Target Request:** `BASIR-PUB-ED45C346` (`scan_1796436156299_5w7cmtr`, `https://bad-demo.unifinitylab.com/`, `wahidsami@gmail.com`)

---

## 1. Executive Summary & Exact Root Cause

The first real live public assessment request (`BASIR-PUB-ED45C346`) completed its accessibility scan (`scan_1796436156299_5w7cmtr`, 1 page) and recorded the `SCAN_COMPLETED` audit event, then stalled with:

- **PDF:** `PENDING`
- **Excel:** `PENDING`
- **Email:** `PENDING`
- **Email attempts:** `0`
- **Resend Sending activity:** None

**Root Cause (100% Verified):**  
`apps/scanner/src/queue/public-assessment-queue.ts` passed BullMQ custom `jobId` strings containing colons (`:`):
- `reports:${requestId}`
- `reports:${requestId}:${forceNonce}`
- `email:${requestId}`
- `email:${requestId}:manual:${forceNonce}`

The installed BullMQ version (`bullmq@^6.3.12`, `apps/scanner/node_modules/bullmq/dist/esm/classes/job.js:909`) explicitly rejects colons in custom job IDs and throws:

```text
Error: Custom Id cannot contain :
```

When `handleScanLifecycleTransition('scan_1796436156299_5w7cmtr', 'completed')` in `apps/scanner/src/services/public-assessment-service.ts` updated `requestStatus` to `'GENERATING_REPORTS'`, appended `SCAN_COMPLETED`, and called `enqueueReportGeneration(request.id)`:
1. BullMQ threw `Error('Custom Id cannot contain :')` before any job was added to Redis.
2. The `.catch(...)` handler in `apps/scanner/src/queue/job-queue.ts` logged the error without failing the scan, and `recoverPendingPublicAssessments()` swallowed enqueue errors on boot.
3. Consequently, no report generation job or email delivery job was ever queued or executed, leaving `PDF`, `Excel`, and `Email` at `PENDING` with `0` email attempts.

---

## 2. Missing Transition & Queue/Worker Findings

- **Scan Completion Hook:** `handleScanLifecycleTransition` correctly transitioned `BASIR-PUB-ED45C346` to `GENERATING_REPORTS` and appended `SCAN_COMPLETED`.
- **Report Queue (`public-assessment-reports`):** `enqueueReportGeneration` failed synchronously during `queue.add(..., { jobId: 'reports:...' })`.
- **Email Queue (`public-assessment-email`):** `enqueueEmailDelivery` had the identical colon-delimited `jobId` bug (`email:...`), which would also fail once reports became ready.
- **Worker Boot Recovery:** `createWorker()` in `apps/scanner/src/index.ts` -> `apps/scanner/src/queue/scan-worker.ts` initializes `createPublicAssessmentWorker()`, which runs `recoverPendingPublicAssessments()` on boot. Because `BASIR-PUB-ED45C346` is already in `requestStatus = 'GENERATING_REPORTS'` with `scanId = 'scan_1796436156299_5w7cmtr'`, boot recovery automatically picks it up once valid BullMQ `jobId`s are used.

---

## 3. Implemented Fixes

### A. Backend Queue Fix (`apps/scanner/src/queue/public-assessment-queue.ts`)
Replaced `:` with `_` in all BullMQ custom `jobId` values:
- `reports_${requestId}`
- `reports_${requestId}_${forceNonce}`
- `email_${requestId}`
- `email_${requestId}_manual_${forceNonce || Date.now()}`

### B. Automated Queue Regression Test (`apps/scanner/src/queue/public-assessment-queue.test.ts`)
Added Vitest tests verifying:
- None of the generated BullMQ `jobId` values contain `:`.
- `handleScanLifecycleTransition('scan_1796436156299_5w7cmtr', 'completed')` enqueues `reports_req-ed45` without throwing.

### C. Arabic & English Localization + Recovery UX (`apps/report-ui`)
Fixed all untranslated labels and enum tokens observed on `/public-assessments` and its details modal:
1. **`apps/report-ui/src/i18n/locales/en.json` & `ar.json`:**
   - Added missing `common.refresh`, `common.dateFrom`, `common.dateTo`.
   - Added `publicAssessmentsAdmin.resendIdLabel`, `downloadPdf`, `downloadExcel`.
   - Added `publicAssessmentsAdmin.statuses` (21 status keys covering request, scan, PDF, Excel, and email statuses).
   - Added `publicAssessmentsAdmin.events` (20 audit event keys including `REQUEST_SUBMITTED`, `SCAN_QUEUED`, `SCAN_STARTED`, `SCAN_COMPLETED`, etc.).
   - Added `publicAssessmentsAdmin.actors` (`VISITOR`, `SYSTEM`, `PROVIDER_WEBHOOK`, `STAFF`).
2. **`apps/report-ui/src/pages/PublicAssessmentsPage.tsx`:**
   - Translated status pills, filter `<option>` labels, audit event titles, actor labels, `Resend Message ID`, and PDF/Excel download tooltips.
   - Enabled the **Retry Reports** button whenever `selectedRequest.scan?.status === 'completed' && (selectedRequest.pdfStatus !== 'READY' || selectedRequest.excelStatus !== 'READY')`, allowing manual recovery of `PENDING` reports as well as `FAILED` ones.

---

## 4. Existing Request Recovery (`BASIR-PUB-ED45C346`)

No scan rerun or database mutation is required:
1. **Automatic on Worker Boot:** When the updated `@raawi-x/scanner` container boots, `recoverPendingPublicAssessments()` queries requests with `requestStatus: 'GENERATING_REPORTS'` and `scanId: { not: null }`, and enqueues `reports_<id>` for `BASIR-PUB-ED45C346`.
2. **Manual Fallback:** Staff can also open `BASIR-PUB-ED45C346` in `/public-assessments` and click **Retry** (`إعادة المحاولة`) without rerunning `scan_1796436156299_5w7cmtr`.
3. Once PDF and Excel reports reach `READY`, the worker automatically enqueues `email_<id>` and sends both reports via Resend to `wahidsami@gmail.com`.

---

## 5. Verification Results

- **Scanner TypeScript Build:** `pnpm --filter @raawi-x/scanner build` — exited `0`.
- **Scanner Vitest Suite:** `pnpm --filter @raawi-x/scanner exec vitest run src/queue/public-assessment-queue.test.ts src/services/resend-idempotency-repair.test.ts src/services/public-assessment-reliability.test.ts src/services/public-assessment-service.test.ts src/api/widget-package-resolver.test.ts src/api/scan-context-separation.test.ts` — `6` test files passed, `33` tests passed (`0` failed, `0` skipped).
- **Report UI Type-check & Build:** `pnpm --filter @raawi-x/report-ui exec tsc --noEmit; pnpm --filter @raawi-x/report-ui build` — exited `0`.
- **Locale Key Parity Check:** `en.json` (`1237` keys) vs `ar.json` (`1237` keys) — `0` missing keys in either locale.
- **Playwright EN/AR Headless Verification (`vite preview`):** Verified `/public-assessments` and the `BASIR-PUB-ED45C346` details modal in both `ar` (`dir="rtl"`) and `en` (`dir="ltr"`):
  - `0` raw translation keys (`common.refresh`, `common.dateFrom`, `common.dateTo`).
  - `0` raw enum tokens (`SCAN_COMPLETED`, `REQUEST_SUBMITTED`, `SCAN_QUEUED`, `SCAN_STARTED`, `GENERATING_REPORTS`, `PENDING`, `System`, `completed`) in Arabic mode.
  - Technical identifiers (`BASIR-PUB-ED45C346` in table, `scan_1796436156299_5w7cmtr`, `https://bad-demo.unifinitylab.com/`, `wahidsami@gmail.com`) preserved as `dir="ltr"`.
  - **Retry Reports** button visible for completed scan with `PENDING` reports.

---

## 6. Scoped Files Changed

1. `apps/scanner/src/queue/public-assessment-queue.ts`
2. `apps/scanner/src/queue/public-assessment-queue.test.ts`
3. `apps/report-ui/src/i18n/locales/en.json`
4. `apps/report-ui/src/i18n/locales/ar.json`
5. `apps/report-ui/src/pages/PublicAssessmentsPage.tsx`
6. `docs/audits/BASIR_PUBLIC_ASSESSMENT_FIRST_REQUEST_DIAGNOSIS.md`

---

## 7. Next Steps for Product Owner

1. Redeploy `@raawi-x/scanner` (API + Worker) and `@raawi-x/report-ui` from `feature/semantic-core`.
2. On worker startup, verify in logs that `recoverPendingPublicAssessments()` enqueues `reports_<id>` for `BASIR-PUB-ED45C346` (or click **Retry** in `/public-assessments`).
3. Confirm PDF/Excel generation completes, Resend delivers the email to `wahidsami@gmail.com`, and `/public-assessments` displays full Arabic translations.
