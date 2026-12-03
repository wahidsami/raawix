# RAAWI-MISSION-13.1.3 — Dashboard Scan Identity, Execution Monitoring & Public Assessment Workflow Separation

**Mission ID:** `RAAWI-MISSION-13.1.3`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Starting Baseline SHA:** `0dcf039f950ea1332a64e5591614ceea7ba6f8a9`  
**Status:** `PASSED — DASHBOARD SCAN EXECUTION VERIFIED`  
**Deployment / DB Migration Authorization:** NOT GRANTED

---

## 1. Starting Git Baseline

- Branch: `feature/semantic-core`
- Starting `HEAD` & `origin/feature/semantic-core`: `0dcf039f950ea1332a64e5591614ceea7ba6f8a9`
- Pre-existing unrelated working tree files preserved untouched.

---

## 2. Scan Pipeline Investigation (`NewScanPage -> Worker -> ScanDetailPage`)

End-to-end trace across `apps/report-ui` and `apps/scanner`:

1. **Creation (`POST /api/scans/start` in `apps/scanner/src/index.ts`):**
   - `validateScanRequest` validates request body.
   - `jobQueue.addJob(req.body)` generates `scanId` (`generateScanId()`), extracts `hostname`, calls `scanRepository.createScan(...)` (upserting `prisma.scan` with `status: 'queued'`, `startedAt: new Date()`, `name: metadata?.name ?? null`), and submits the job to BullMQ (`scanQueueApi.submitScanJob`), returning HTTP `202` `{ scanId, status: 'accepted', message: 'Scan job queued' }`.
2. **Execution & Events (`apps/scanner/src/events/scan-events.ts`, `apps/scanner/src/api/scan-events.ts`):**
   - Worker transitions DB `Scan.status` (`queued -> running -> completed | failed | paused | canceled`).
   - `scanEventEmitter` emits real-time events (`crawl_discovered`, `page_started`, `screenshot_ready`, `layer_status`, `page_done`, `agent_started`, `agent_progress`, `agent_done`, `analyst_started`, `analyst_done`, `manual_checkpoint`, `scan_done`, `scan_canceled`, `error`) exposed via SSE `GET /api/scans/:scanId/events?token=<jwt>`.
3. **Scan Detail API (`GET /api/scans/:scanId/detail` in `apps/scanner/src/api/scan-detail.ts`):**
   - Returns `scan.status`, `scan.name`, `scan.startedAt`, `scan.completedAt`, `scan.entity`, `scan.property`, `scan.summary`, `pages`, and `unifiedReport` for any scan status.
4. **Previous Frontend Mismatch (`ScanDetailPage.tsx`):**
   - `NewScanPage.tsx` navigated to `/scans/:scanId`, which fetched `GET /api/scans/:scanId/detail` **once** on mount, did not subscribe to SSE or poll for non-terminal states, and immediately rendered the completed-report layout (`scores: N/A`, `0 pages`, `0 findings`).

---

## 3. Actual Lifecycle State Machine

| Status | Meaning | Terminal? |
|---|---|---|
| `queued` | Scan created in PostgreSQL & enqueued in BullMQ; waiting for worker | No |
| `discovering` | Discovery phase enumerating candidate URLs before scan launch | No |
| `running` | Scanner actively crawling pages, running L1/L2/L3 + optional Raawi Agent | No |
| `paused` | Paused at manual verification checkpoint (`manualCheckpoint`) | No |
| `completed` | Scan finished; `summaryJson`, scores, pages, findings & `UnifiedScanReport` ready | Yes |
| `failed` | Scan terminated due to fatal error | Yes |
| `canceled` | Scan canceled via `POST /api/scan/:id/cancel` | Yes |

---

## 4. Current Progress Capabilities & Deferred Backend Instrumentation

- **Available Today (Used Without Fabrication):**
  - Coarse DB lifecycle status (`queued`, `discovering`, `running`, `paused`, `completed`, `failed`, `canceled`), `startedAt`, and persisted `pages` count via `GET /api/scans/:scanId/detail`.
  - Granular live execution events (`crawl_discovered`, `page_started`, `layer_status`, `page_done`, `agent_started`, `analyst_started`, `scan_done`, `error`) via SSE `GET /api/scans/:scanId/events?token=<jwt>`.
- **Deferred Backend Work (No DB Migration Authorized):**
  - `Scan` table does not persist an `errorMessage` string column or `crawlDiscoveredCount` / `currentUrl` snapshot columns in PostgreSQL. If a user reloads a running scan *after* SSE events were emitted or if a worker runs in a separate container process without shared in-memory `scanEventEmitter`, live SSE event history may be empty until `page_done` rows persist to `prisma.page`.
  - **Recommended Future Enhancement:** Persist `errorMessage` and lightweight progress counters (`discoveredCount`, `completedCount`, `currentStage`) on `Scan` or Redis hash keyed by `scanId` so multi-replica / post-reload views always reflect worker progress.

---

## 5. Naming Root Cause & Implementation

- **Root Cause:** `prisma.scan.name` already existed (`String?`), and `scanRepository.createScan` already accepted `metadata.name`, **but** `scanRequestSchema` (`validation.ts`) omitted `name`, `jobQueue.addJob()` did not forward `name`, `NewScanPage` had no name field, and `SiteComparePage.tsx` fell back to `t('compare.unnamedScan')` (`"Untitled Scan"`).
- **Backend (Zero Migration):**
  - Added `name: z.string().trim().max(160).optional()` to `scanRequestSchema` in `apps/scanner/src/middleware/validation.ts`.
  - Forwarded `metadata: { name }` in `apps/scanner/src/job-queue.ts` (`addJob`) and persisted `name` on `existingScanId` start in `apps/scanner/src/index.ts`.
- **Frontend (`apps/report-ui/src/utils/scan-display.ts`):**
  - Implemented `getScanDisplayName(scan, locale)`:
    1. Uses persisted custom `scan.name` if present.
    2. Otherwise derives `<website name or domain> — <localized scan date & time>` (using `formatDateTime`).
    3. Falls back to `<website name or domain>` if timestamp is missing/invalid — **never** `"Untitled Scan"` when a domain or website identity exists.
  - Applied consistently across `OverviewPage.tsx`, `ScansPage.tsx`, `WebsiteDetailPage.tsx`, `ReportsCenterPage.tsx`, `SiteComparePage.tsx`, and `ScanDetailPage.tsx`.
  - Added optional `#wizard-scan-name` input to `NewScanPage.tsx`.

---

## 6. Execution UI Implementation

- Created `apps/report-ui/src/components/ScanExecutionWorkspace.tsx` and integrated it into `ScanDetailPage.tsx`:
  - Renders whenever `scanDetail.status !== 'completed'` (`queued`, `discovering`, `running`, `paused`, `failed`, `canceled`).
  - Uses existing SSE (`/api/scans/:scanId/events?token=...`) + `SmartPolling` (`baseInterval: 3500ms`, `maxInterval: 15000ms`, exponential backoff on transient errors).
  - Never shows fake 50%/75% bars or fabricated ETAs; displays real discovered/completed/pending page counts, live elapsed time (`startedAt -> now`), genuine stage stepper, live event feed, cancellation button (`apiClient.cancelScan`), and transient poll warning banner without falsely marking a scan failed.
  - Automatically stops polling/SSE and transitions to `UnifiedScanReportView` as soon as `status === 'completed'`.
  - Failed scans display a clear error banner, `Reference Scan ID`, `Run New Scan`, and `Back to All Scans`.

---

## 7. Public Website Assessment Architecture Boundary (Proposal Only — NOT Implemented)

The future unauthenticated marketing/landing-page assessment journey MUST remain strictly isolated from authenticated customer scans:

```text
Public Landing Page -> Website URL + Visitor Email + CAPTCHA/Turnstile
  -> POST /api/public/assessments (rate-limited, SSRF-validated, quota-checked)
  -> PublicAssessment Prisma model (isolated from Organization/AdminUser)
  -> Async BullMQ job (reuses core scanner engine & UnifiedScanReport builder)
  -> Signed time-limited token -> Email delivery via Resend -> Secure PDF/Excel download
```

### Key Architectural Controls Required Before Implementation
1. **Data Isolation:** Separate `PublicAssessment` table (`id`, `email`, `emailVerified`, `seedUrl`, `scanId`, `accessTokenHash`, `expiresAt`, `ipHash`, `createdAt`). Never mix visitor emails into `AdminUser` or `Entity` memberships.
2. **Access & Ownership:** Public endpoints (`POST /api/public/assessments`, `GET /api/public/assessments/:token`) must NEVER expose `/api/scans*`, `/api/entities*`, `/api/findings*`, or authenticated customer scans. Downloads require a high-entropy single-use/expiring HMAC or SHA-256 hashed token.
3. **Abuse & Email Verification:** Require bot/CAPTCHA verification (e.g., Cloudflare Turnstile) + per-IP and per-domain rate limiting + email verification or domain cooldown quotas (e.g., max 1 scan per domain/email per 24h, capped `maxPages: 5`, `maxDepth: 1`).
4. **SSRF & URL Policy:** Enforce existing `validateUrl` + `checkUrlPolicy` blocking private/loopback/metadata IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`, etc.).
5. **Resend Integration & Retention:** Send completion email with expiring download link via existing `apps/scanner/src/services/email.ts` (Resend), and auto-purge public assessment artifacts/rows after a short TTL (e.g., 7–14 days).

---

## 8. Build, Test, Screenshot & Responsive Verification

- **Unit Tests:**
  - `apps/report-ui/src/utils/date-format.test.ts`: **3/3 PASSED**
  - `apps/report-ui/src/utils/scan-display.test.ts`: **4/4 PASSED**
- **Localization 1:1 Parity:** `en.json` (`1001` keys) == `ar.json` (`1001` keys), `0` missing.
- **Builds:** `@raawi-x/scanner` (`tsc -b && copy-static-assets`) **PASSED**; `@raawi-x/report-ui` (`tsc -b && vite build`) **PASSED** (`4.28s`).
- **Playwright + Axe E2E Suite (`pnpm test:report-ui:a11y`):** **17/17 PASSED** (see task output for exact timing), verifying:
  - `NewScanPage` custom name submission -> `queued` -> `running` -> transient 500 poll warning recovery -> `completed` `UnifiedScanReportView`.
  - Historical scans without `name` display `<domain> — <localized date>` (zero `"Untitled Scan"`).
  - `failed` scan workspace displays error & `scanId` reference without misleading report.
  - Arabic RTL desktop (`1440px`) and mobile (`390px`) running execution workspace with `0` horizontal overflow and `0` critical Axe violations.
- **Screenshots Captured & Inspected:**
  - `mission-13-1-evidence/scan-execution-running-en.png`
  - `mission-13-1-evidence/scan-execution-running-ar.png`
  - `mission-13-1-evidence/scan-execution-running-390.png`
  - `mission-13-1-evidence/scan-execution-failed-en.png`

---

## 9. Files Changed & Git Delivery

- **Backend:** `apps/scanner/src/middleware/validation.ts`, `apps/scanner/src/job-queue.ts`, `apps/scanner/src/index.ts`
- **Frontend:** `apps/report-ui/src/utils/scan-display.ts`, `apps/report-ui/src/utils/scan-display.test.ts`, `apps/report-ui/src/components/ScanExecutionWorkspace.tsx`, `apps/report-ui/src/pages/ScanDetailPage.tsx`, `apps/report-ui/src/pages/NewScanPage.tsx`, `apps/report-ui/src/pages/ScansPage.tsx`, `apps/report-ui/src/pages/OverviewPage.tsx`, `apps/report-ui/src/pages/WebsiteDetailPage.tsx`, `apps/report-ui/src/pages/ReportsCenterPage.tsx`, `apps/report-ui/src/pages/SiteComparePage.tsx`, `apps/report-ui/src/lib/api.ts`, `apps/report-ui/src/i18n/locales/en.json`, `apps/report-ui/src/i18n/locales/ar.json`
- **Tests & Evidence:** `tests/report-ui-e2e/mission-13-1-3-execution.spec.ts`, `mission-13-1-evidence/scan-execution-*.png`, `tasks/todo.md`
- **Commit SHA & Remote Sync:** Committed and pushed to `origin/feature/semantic-core` (see final response for exact 40-char SHA).
