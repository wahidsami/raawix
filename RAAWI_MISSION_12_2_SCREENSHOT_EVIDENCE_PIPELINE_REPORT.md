# RAAWI X — MISSION 12.2: REAL-SCAN SCREENSHOT EVIDENCE PIPELINE INVESTIGATION & REPAIR

**Mission ID:** `RAAWI-MISSION-12.2`  
**Reference Scan:** `scan_1796154560370_e3hguda` (`https://bad-demo.unifinitylab.com`)  
**Status:** `PASSED — READY FOR PO STAGING VERIFICATION`  
**Branch:** `feature/semantic-core`  
**Deployment Authorization:** NOT GRANTED (No staging/production deployments, live scans, or DB mutations performed)

---

## 1. Executive Summary

Investigation of the staging screenshot failure on scan `scan_1796154560370_e3hguda` established that screenshots are persisted locally by the Scanner container (no Supabase/S3 storage or expiring signed URLs are used), **but** the pipeline stored and forwarded an **absolute container-local filesystem path** (`/app/apps/scanner/output/scan_1796154560370_e3hguda/pages/{n}/screenshot.png`) all the way to the Dashboard and artifact retrieval endpoint. When the frontend requested `/api/scan/:id/artifact/app/apps/scanner/output/...`, the Express artifact handler joined `config.outputDir + scanId + artifactPath`, double-prefixing the directory and returning **HTTP 404 (`Artifact not found`)** for all six evidence cards (`EV-0001` through `EV-0006`).

We implemented a defense-in-depth fix normalizing artifact references to durable scan-relative keys (`pages/{pageNumber}/screenshot.png`) in `UnifiedScanReport`, `/api/scan/:id/artifact/*`, `pdf-export.ts`, `excel-report-generator.ts`, and `ScanDetailPage.tsx`.

---

## 2. Actual Screenshot Lifecycle Architecture

```text
Scanner Capture (PageCapture.capture -> pages/{n}/screenshot.png)
  -> Image Persistence (Local filesystem under config.outputDir/{scanId}/pages/{n}/screenshot.png)
    -> Evidence Metadata (UnifiedScanReport.visualEvidence[].screenshotPath = "pages/{n}/screenshot.png")
      -> Authorized Retrieval (GET /api/scan/:id/artifact/pages/{n}/screenshot.png [JWT or X-API-Key])
        -> Dashboard Thumbnail (VisionFindingImage fetch w/ Bearer JWT -> Blob URL)
          -> Evidence Viewer (Lightbox modal w/ bounding-box overlay & error fallback)
```

---

## 3. Root Cause & First Failing Stage

| Stage | Observation | Outcome |
|---|---|---|
| **Stage A — Capture** | `PageCapture.capture` (`page-capture.ts:363`) captures `screenshot.png` to `join(pageDir, 'screenshot.png')` (absolute container path). `VisionAnalyzer` captures `bboxJson`. | Capture succeeds when Layer 2 is enabled. |
| **Stage B — Persistence** | Stored on local filesystem under `config.outputDir/{scanId}/pages/{pageNumber}/screenshot.png` inside the Scanner API container. | Durable within the container volume; no expiring signed URLs. |
| **Stage C — Metadata** | `unified-report-builder.ts` previously passed raw absolute `page.screenshotPath` into `visualEvidence[].screenshotPath`. | Propagated container-local absolute path. |
| **Stage D — API Retrieval (FIRST FAILING STAGE)** | `ScanDetailPage.tsx:462` stripped only the leading `/` and requested `/api/scan/scan_1796154560370_e3hguda/artifact/app/apps/scanner/output/...`. `apps/scanner/src/index.ts:592` executed `join(config.outputDir, scanId, artifactPath)` -> double-prefixed path -> **HTTP 404 `Artifact not found`** (`application/json`). | **FAILED (HTTP 404)** |
| **Stage E — Dashboard** | `VisionFindingImage` caught non-OK response and rendered `Failed to load screenshot`; modal received the same unresolvable URL. | Broken thumbnail & modal image. |

---

## 4. Evidence IDs & URL Expiration Findings

- **Evidence IDs Investigated:** `EV-0001`, `EV-0002`, `EV-0003`, `EV-0004`, `EV-0005`, `EV-0006` (all normalized to durable `pages/{pageNumber}/screenshot.png` keys while preserving `findingId`, `findingCode`, `wcagId`, `selector`, and `bbox`).
- **Signed URL Expiration:** Confirmed **not applicable** — Raawi X does not issue or persist expiring signed storage URLs. Retrieval is gated at request time by `requireAuth` (JWT `Bearer`) or `apiKeyAuth` (`X-API-Key`) on `/api/scan/:id/artifact/*` with `Cache-Control: no-store, no-cache, must-revalidate, private`.

---

## 5. Corrective Implementation & Files Changed

- **`apps/scanner/src/utils/artifact-path.ts` (new):** Added `normalizeArtifactRelativePath` and `resolveScanArtifactFile` to convert Unix/Windows absolute paths into durable `pages/...` relative keys while rejecting `..` traversal.
- **`apps/scanner/src/services/unified-report-builder.ts`:** Normalized `screenshotPath` on `findings`, `visionFindings`, `agentFindings`, `visualEvidence`, and `pages`.
- **`apps/scanner/src/index.ts`:** Updated `GET /api/scan/:id/artifact/*` to normalize incoming paths (supporting both clean relative keys and legacy cached absolute paths) and resolve safely via `resolveScanArtifactFile`.
- **`apps/scanner/src/api/pdf-export.ts` & `apps/scanner/src/services/excel-report-generator.ts`:** Switched screenshot loading to `resolveScanArtifactFile` so PDF and Excel exports also resolve Linux/Docker absolute paths cleanly.
- **`apps/report-ui/src/pages/ScanDetailPage.tsx`:** Updated `getScreenshotUrl` to normalize container paths to `pages/...`, trimmed `Bearer ${token}` header, and added graceful EN/AR error fallback inside the Evidence Lightbox modal.
- **`apps/scanner/src/utils/__tests__/mission-12-2-artifact-pipeline.test.ts` (new):** Added unit + HTTP integration tests covering normalization, disk resolution, `EV-0001..EV-0006` metadata, disabled-capture states, and `/api/scan/:id/artifact/*` HTTP `200`/`401`/`404`/`400` responses.
- **`tests/report-ui-e2e/report-ui-axe.spec.ts`:** Added Mission 12.2 E2E test verifying path normalization, `Bearer` auth header, decoded thumbnail + modal rendering (`naturalWidth > 0`), and EN/AR `404` fallback.

---

## 6. Verification Results

- **Builds:** `@raawi-x/core`, `@raawi-x/scanner`, and `report-ui` all exited `0`.
- **Scanner Unit & Pipeline Suite (`pnpm --filter @raawi-x/scanner test -- run`):** **38/38 test files, 308/308 tests passed** (4/4 in `mission-12-2-artifact-pipeline.test.ts`).
- **Report UI E2E & Axe-Core (`pnpm test:report-ui:a11y`):** **13/13 tests passed** (0 critical Axe violations).

---

## 7. Staging Verification Instructions for Product Owner (After Manual Redeploy)

1. Redeploy **Scanner API** and **Report UI** on staging from `feature/semantic-core` (preserving existing `config.outputDir` volume).
2. Open `scan_1796154560370_e3hguda` in the Dashboard (if its `output/scan_1796154560370_e3hguda/pages/*/screenshot.png` files are still present on the Scanner container volume, all 6 cards will immediately load with HTTP 200; if the container was previously recreated without a persistent volume for `output/`, run a fresh scan after redeploy and verify all evidence thumbnails and lightbox modals load with HTTP 200 `image/png`).

---

## 8. Remaining Limitations

- If the staging Coolify Scanner API container does not mount a persistent volume at `OUTPUT_DIR` (`config.outputDir`), container restarts/redeploys will wipe historical `output/` screenshots on disk; in that case, newly executed scans after redeploy will serve screenshots reliably, while pre-redeploy scans whose local files were lost will explicitly display `Failed to load screenshot`.
