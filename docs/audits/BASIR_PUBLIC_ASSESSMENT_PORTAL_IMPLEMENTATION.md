# BASIR-PUBLIC-ASSESSMENT-PORTAL-01
## Public Website Accessibility Assessment, Lead Management & Automated Report Delivery

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `26a59d51c309b6a746719543db3d183e2ffedf4b`  
**Date:** 2026-12-05

---

## 1. Feature Architecture

Basir now provides two integrated components for public lead generation while preserving strict isolation from registered partner operations:
1. **Public Assessment Portal (`/assess` & `/public-assessment`):** Unauthenticated bilingual (EN/AR) SaaS landing page and assessment request form submitting to `POST /api/public/assessments`.
2. **Automated Assessment, Report & Delivery Pipeline:** Queues an `ON_THE_FLY` scan with `scanOrigin = PUBLIC_ASSESSMENT`, captures DOM findings and visual screenshots (with AI Vision and AssistiveMap generation disabled), generates both PDF and Excel reports via Basir's existing exporters, delivers them via Resend, tracks delivery via signed webhooks, and exposes full lifecycle/audit visibility in the authenticated dashboard (`/public-assessments`).

## 2. Public Landing Page Implementation

- Implemented [PublicAssessmentPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/PublicAssessmentPage.tsx), mounted at `/assess` and `/public-assessment` in [App.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/App.tsx) (plus link on [LoginForm.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/components/auth/LoginForm.tsx)).
- Includes all 9 required sections: navigation header with Basir branding and EN/AR toggle, hero section, prominent assessment request form (`fullName`, `email`, optional `organization`, `websiteUrl`, required `consentAccepted`), how it works, report contents, clearly labeled illustrative sample preview, why digital accessibility matters, CTA, and privacy footer.

## 3. English and Arabic Design / Localization

- Uses Basir's existing `useLanguage()` hook (`localStorage` key `raawix_lang`), Cairo Google Font, and `[dir="rtl"]` / `html[lang="ar"]` CSS rules in `index.css`.
- Added `publicPortal`, `publicAssessmentsAdmin`, and `nav.publicAssessments` to [en.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/en.json) and [ar.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/ar.json) (`1187` keys each, `0` missing).

## 4. Public Request Lifecycle

`RECEIVED` → `QUEUED` → `SCANNING` → `GENERATING_REPORTS` → `READY_TO_SEND` → `DELIVERED` (or `FAILED` with recoverable retry without rerunning completed scans).

## 5. Data Model & Migration

- Added `ScanOrigin` (`USER_DASHBOARD`, `API_LEGACY`, `PUBLIC_ASSESSMENT`), `PublicAssessmentStatus`, `ReportArtifactStatus`, `EmailDeliveryStatus`, `PublicAssessmentRequest`, and append-only `PublicAssessmentAuditEvent` to [schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma).
- Migration: [migration.sql](file:///d:/Waheed/RaawiX/apps/scanner/prisma/migrations/20261205120000_public_assessment_portal/migration.sql) (non-destructive; adds `Scan.scanOrigin` defaulting to `'USER_DASHBOARD'` and creates the two new tables).

## 6. Scan Context & Origin Handling

- Public requests enforce `scanContext = 'ON_THE_FLY'` and `scanOrigin = 'PUBLIC_ASSESSMENT'` in [public-assessment.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/public-assessment.ts) and [scan-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/scan-repository.ts).
- Never associates `entityId` or `propertyId`, never resolves entities from hostnames, and never enters entity scan history or entity compliance analytics.

## 7. No-AssistiveMap / No-AI-Vision Guarantees

- In [job-queue.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/job-queue.ts), when `resolveAuthoritativeScanContext` reports `scanOrigin === 'PUBLIC_ASSESSMENT'`, the worker forces `layer3 = false`, `analysisAgent = false`, and `disableAiVision = true`, while keeping `layer2 = true` and `screenshotMode = 'full'`.
- In [page-capture.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/page-capture.ts), `disableAiVision` skips `VisionAnalyzer` completely while preserving `page.screenshot(...)` capture.

## 8. PDF and Excel Generation

- Extracted `exportScanPdfBuffer(...)` in [pdf-export.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/pdf-export.ts) so both `POST /api/reports/export` and `PublicAssessmentService` reuse the exact same Chromium/fallback PDF engine.
- Reused `ExcelReportGenerator.generateExcelReport(scanId, locale)` ([excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts)).
- PDF and Excel generation are isolated in [public-assessment-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/public-assessment-service.ts) so failure in one does not discard the other or rerun the scan.

## 9. Resend Integration & 10. Email Delivery Status Tracking

- Reuses `resend` (`^4.0.0`) with server-side `config.resendApiKey` and `config.resendFromEmail`.
- Attaches both PDF and Excel when combined size <= `PUBLIC_ASSESSMENT_MAX_ATTACHMENT_BYTES` (default 15 MB); otherwise generates a SHA-256 hashed, 7-day expiring download token served via `GET /api/public/assessments/download/:token`.
- Tracks `PENDING`, `SENDING`, `ACCEPTED`, `DELIVERED`, `FAILED`, `BOUNCED`, `RETRY_REQUESTED`, plus `resendMessageId` and timestamps.
- `POST /api/webhooks/resend` verifies Svix HMAC-SHA256 signatures (`svix-id`, `svix-timestamp`, `svix-signature`, 5-minute replay window) and deduplicates events by `svixId`.

## 11. Dashboard Management & 12. Activity / Audit History

- Added [PublicAssessmentsPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/PublicAssessmentsPage.tsx) at `/public-assessments` (nav item `Public Assessment Requests` / `طلبات الفحص العام` in [Sidebar.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/components/layout/Sidebar.tsx)).
- Powered by authenticated endpoints in [public-assessment-admin.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/public-assessment-admin.ts): search, status/email/date filters, pagination, request detail modal, PDF/Excel downloads, failed-report retry, manual email resend (requiring both reports `READY` and recording staff `actorId` + `actorLabel`), and append-only chronological audit timeline.

## 13. Security & Anti-Abuse Protections

- Per-IP `express-rate-limit` (`PUBLIC_ASSESSMENT_RATE_LIMIT_MAX`, default 5 / 15m) on `POST /api/public/assessments`.
- Duplicate/idempotency protection (`idempotencyKey` + 30-minute `(email, canonicalUrl)` window).
- Full SSRF protection via `validateUrl` + `checkUrlPolicy` (blocks localhost, private IPs, cloud metadata).
- Cryptographically random SHA-256-hashed expiring tokens for oversized report downloads.
- Signed Svix webhook verification (`RESEND_WEBHOOK_SECRET`).

## 14. Concurrency & Queue Configuration

- Reuses existing BullMQ queue (`raawi-x-scan-queue`) and worker (`concurrency: config.maxConcurrentScans || 2`, without increasing global replicas or concurrency).
- Public assessment conservative profile ([config.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/config.ts)): `maxPages: 5`, `maxDepth: 1`, `pageTimeoutMs: 25000`, `totalTimeoutMs: 180000`.
- Report generation and Resend delivery run asynchronously via `setImmediate` after scan completion so slow email/PDF operations do not block scan workers or rerun completed scans.

## 15. Automated Test Results & 16. Build / Lint Results

- **Verified through automated tests:**
  - `pnpm --filter @raawi-x/scanner exec vitest run src/services/public-assessment-service.test.ts src/api/widget-package-resolver.test.ts src/api/scan-context-separation.test.ts` → **3 test files passed, 17 tests passed** (`6` new tests in `public-assessment-service.test.ts`).
  - EN/AR locale key parity (`en.json` vs `ar.json`) → **1187 keys each, 0 missing**.
- **Verified locally (builds & type-checks):**
  - `pnpm --filter @raawi-x/scanner exec prisma generate` → exited `0`.
  - `pnpm --filter @raawi-x/scanner build` → exited `0`.
  - `pnpm --filter @raawi-x/report-ui exec tsc --noEmit` → exited `0`.
  - `pnpm --filter @raawi-x/report-ui build` → exited `0`.
- **Not verified:** Live staging submission, live Resend delivery, and live webhook callbacks (pending PO deployment & env configuration).

## 17. Required Environment Configuration

- `RESEND_API_KEY` (server-side Resend key)
- `RESEND_FROM_EMAIL` (verified Resend sender address, e.g. `reports@basir.unifinitylab.com`)
- `RESEND_WEBHOOK_SECRET` (Svix signing secret `whsec_...` from Resend webhook dashboard, pointing to `https://<scanner-api>/api/webhooks/resend`)
- `PUBLIC_ASSESSMENT_PORTAL_URL` (public API/portal base URL for expiring download links)
- Optional overrides: `PUBLIC_ASSESSMENT_MAX_PAGES` (5), `PUBLIC_ASSESSMENT_MAX_DEPTH` (1), `PUBLIC_ASSESSMENT_RATE_LIMIT_MAX` (5)

## 18. Migration Requirements & 19. Deployment Sequence

1. Backup staging PostgreSQL database.
2. Run `pnpm --filter @raawi-x/scanner exec prisma migrate deploy` (applies `20261205000000_scan_context_separation` if not yet applied, and `20261205120000_public_assessment_portal`).
3. Configure `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET`, and `PUBLIC_ASSESSMENT_PORTAL_URL` in Coolify scanner service.
4. Redeploy `@raawi-x/scanner` (API + BullMQ worker) and `@raawi-x/report-ui` in Coolify.
5. Configure Resend webhook endpoint `https://<scanner-api>/api/webhooks/resend` for `email.delivered`, `email.bounced`, `email.complained`, `email.delivery_delayed`, `email.failed`.

## 20. Remaining Limitations & Risks

- Without `RESEND_WEBHOOK_SECRET`, `/api/webhooks/resend` returns `503` (fail-closed) and `emailStatus` stays `ACCEPTED` rather than transitioning to `DELIVERED`/`BOUNCED`.
- `POST /api/public/assessments` uses IP rate limiting + idempotency + SSRF checks; if the PO later wants interactive CAPTCHA (e.g., Cloudflare Turnstile), a token verification hook can be added to `submitSchema`.

## 21. Exact Changed Files

- `apps/scanner/prisma/schema.prisma`
- `apps/scanner/prisma/migrations/20261205120000_public_assessment_portal/migration.sql`
- `apps/scanner/src/config.ts`
- `apps/scanner/src/scan-pipeline.ts`
- `apps/scanner/src/crawler/page-capture.ts`
- `apps/scanner/src/db/scan-repository.ts`
- `apps/scanner/src/api/scan-context.ts`
- `apps/scanner/src/api/pdf-export.ts`
- `apps/scanner/src/api/dashboard.ts`
- `apps/scanner/src/api/public-assessment.ts`
- `apps/scanner/src/api/public-assessment-admin.ts`
- `apps/scanner/src/services/public-assessment-service.ts`
- `apps/scanner/src/services/public-assessment-service.test.ts`
- `apps/scanner/src/job-queue.ts`
- `apps/scanner/src/index.ts`
- `apps/report-ui/src/lib/api.ts`
- `apps/report-ui/src/App.tsx`
- `apps/report-ui/src/components/layout/Sidebar.tsx`
- `apps/report-ui/src/components/auth/LoginForm.tsx`
- `apps/report-ui/src/utils/route-titles.ts`
- `apps/report-ui/src/i18n/locales/en.json`
- `apps/report-ui/src/i18n/locales/ar.json`
- `apps/report-ui/src/pages/PublicAssessmentPage.tsx`
- `apps/report-ui/src/pages/PublicAssessmentsPage.tsx`
- `docs/audits/BASIR_PUBLIC_ASSESSMENT_PORTAL_IMPLEMENTATION.md`
