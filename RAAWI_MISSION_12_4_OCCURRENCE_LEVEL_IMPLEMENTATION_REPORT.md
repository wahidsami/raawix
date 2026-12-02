# RAAWI X — MISSION 12.4 IMPLEMENTATION REPORT
## Occurrence-Level Accessibility Finding Architecture & Individual Visual Evidence

**Mission ID:** `RAAWI-MISSION-12.4`  
**Branch:** `feature/semantic-core`  
**Forensic Baseline:** Mission 12.3 (`5815fdfe5f1c95c8766b510e0455aac4bc53ada6`)  
**Status:** Implemented & Verified Locally (Pending Staging Verification; Deployment Not Authorized)

---

## 1. Executive Summary

Mission 12.4 implements occurrence-level accessibility reporting across the full Raawi X stack—from DOM/computed-style capture and WCAG rules through `UnifiedScanReport`, Dashboard Technical View, Findings Workspace, Scan Comparison, PDF export, and Excel export—while preserving rule-level `(page, rule)` WCAG A/AA/AAA compliance scoring and requiring **zero Prisma database schema migrations**.

### Key Architectural Outcomes
1. **Canonical Occurrence Identity & Contract (`@raawi-x/core`):** Added `UnifiedFindingOccurrence`, `UnifiedOccurrenceCounts`, `OCCURRENCE_IDENTITY_VERSION` (`occ-v1`), `generateTargetFingerprint`, `generateOccurrenceId`, and `deduplicateOccurrences`.
2. **Unique Target Selectors & Document-Space Coordinates (`@raawi-x/scanner`, `@raawi-x/rules`):** Replaced ambiguous tag-only selectors with unique `:nth-of-type(n)` CSS selector paths (`getSelector`, `getDomPath`), attached `document-css-pixels` bounding boxes with `screenshotWidth`/`screenshotHeight` metadata, raised focus (`30 -> 200`) and contrast (`50 -> 250`) capture budgets, and preserved `1.4.3` `needsReview` + `2.4.13` target-level focus appearance diagnostics.
3. **Unified Report Expansion (`unified-report-builder.ts`):** Expanded `Finding.evidenceJson[]` into deduplicated `occurrences` and per-occurrence `visualEvidence` (`EV-xxxx`), with `occurrenceCounts` (`bySeverity`, `byWcag`, `byPage`) and graceful `isHistoricalFallback: true` handling for legacy scans with empty `evidenceJson`.
4. **Full-Page Bounding Box Scaling Fix (Zero Hardcoded `720px`):** Replaced hardcoded `(bbox.y / 720)` and `(bbox.height / 720)` scaling in `ScanDetailPage.tsx` and `unified-pdf-builder.ts` with `(bbox.screenshotWidth || 1280)` and `(bbox.screenshotHeight || 720)` plus bounds validation.
5. **Multi-Channel Parity:**
   - **Dashboard Technical View (`UnifiedScanReportView.tsx`):** Grouped by WCAG criterion with Expand All / Collapse All, occurrence-level search (`selector`, `WCAG`, `URL`), and per-occurrence **Inspect Screenshot** buttons.
   - **Findings Workspace (`GET /api/findings` & `FindingsPage.tsx`):** Expanded persisted findings to occurrence records with selector display and authenticated screenshot inspection modal.
   - **Scan Comparison (`scan-comparator.ts` & `scan-detail.ts`):** Expanded rule findings to individual occurrences via `expandFindingEvidenceToComparatorInputs` so resolved/persistent/new elements (e.g., 5 → 3 contrast elements) are tracked individually.
   - **PDF & Excel (`unified-pdf-builder.ts`, `excel-report-generator.ts`):** Detailed PDF table and visual evidence cards render per-occurrence items; Excel adds a dedicated `Finding Occurrences` / `تكرارات النتائج الفردية` worksheet alongside the existing `WCAG Findings` / `نتائج WCAG` worksheet and per-occurrence highlighted thumbnails.

---

## 2. Modified Files Inventory

| Package / App | File | Summary of Changes |
|---|---|---|
| `@raawi-x/core` | `packages/core/src/index.ts` | Extended `EvidenceItem`, `ComputedStyleData`, `ComputedFocusEvidence`, `ComputedContrastEvidence`, `ComputedTargetSizeEvidence`, `ComputedFocusObscurationEvidence` with `bbox`, `domPath`, `elementTag`, `accessibleName`, `metadata`, `screenshotMetadata`, `elementGeometry`. |
| `@raawi-x/core` | `packages/core/src/unified-report.ts` | Added `UnifiedFindingOccurrence`, `UnifiedOccurrenceCounts`, `OCCURRENCE_IDENTITY_VERSION`, `stableHashHex`, `generateTargetFingerprint`, `generateOccurrenceId`, `deduplicateOccurrences`, and `occurrenceId` on `UnifiedVisualEvidenceItem`. |
| `@raawi-x/rules` | `packages/rules/src/wcag-rules.ts` | Updated `1.1.1`, `4.1.2`, `2.4.4`, `2.4.7`, `1.4.3` with unique `:nth-of-type` selectors, `domPath`, `elementTag`, `bbox` lookup, structured `metadata`, and `1.4.3` `needsReview` inclusion. |
| `@raawi-x/rules` | `packages/rules/src/wcag-2-2-rules.ts` | Updated `2.4.13` to emit target-level `needs_review` / `fail` occurrences when `computedStyles.focus` is present. |
| `@raawi-x/scanner` | `apps/scanner/src/crawler/computed-styles-capture.ts` | Added `:nth-of-type` `getSelector`, `getDomPath`, `toDocumentBbox`, `screenshotMetadata`, `elementGeometry` (cap 300), focus cap 200, contrast cap 250. |
| `@raawi-x/scanner` | `apps/scanner/src/crawler/page-capture.ts` | Attached PNG dimensions (`screenshotWidth`, `screenshotHeight`, `captureMode`) onto `computedStyles.screenshotMetadata`. |
| `@raawi-x/scanner` | `apps/scanner/src/services/unified-report-builder.ts` | Expanded `evidenceJson[]` into `occurrences`, per-occurrence `visualEvidence`, `occurrenceCounts`, historical fallback, and preserved rule-level `scores`. |
| `@raawi-x/scanner` | `apps/scanner/src/utils/scan-comparator.ts` | Added `expandFindingEvidenceToComparatorInputs` for occurrence-level comparison. |
| `@raawi-x/scanner` | `apps/scanner/src/api/scan-detail.ts` | Updated comparison `mapFindings` to use `expandFindingEvidenceToComparatorInputs`. |
| `@raawi-x/scanner` | `apps/scanner/src/api/dashboard.ts` | Added `expandFindingToWorkspaceOccurrences` and updated `GET /api/findings` to return occurrence-level items. |
| `@raawi-x/scanner` | `apps/scanner/src/services/unified-pdf-builder.ts` | Rendered actionable `report.occurrences`, `occurrenceCounts` overview row, and full-page `screenshotWidth`/`screenshotHeight` bbox overlay scaling. |
| `@raawi-x/scanner` | `apps/scanner/src/services/excel-report-generator.ts` | Added `Finding Occurrences` / `تكرارات النتائج الفردية` sheet + Executive Summary occurrence metrics while keeping `WCAG Findings` / `نتائج WCAG`. |
| `@raawi-x/report-ui` | `apps/report-ui/src/pages/ScanDetailPage.tsx` | Replaced hardcoded `720px` bbox scaling in `handleInspectUnifiedScreenshot` and `renderScreenshotThumb` with `screenshotWidth`/`screenshotHeight`. |
| `@raawi-x/report-ui` | `apps/report-ui/src/components/UnifiedScanReportView.tsx` | Grouped Technical View by WCAG criterion with Expand/Collapse All, occurrence search, and per-occurrence `Inspect Screenshot`. |
| `@raawi-x/report-ui` | `apps/report-ui/src/pages/FindingsPage.tsx` | Displayed occurrence selector, expanded search, and added authenticated **Inspect Screenshot** modal with bbox overlay. |
| `@raawi-x/report-ui` | `apps/report-ui/src/lib/api.ts` | Extended `getFindings` TypeScript contract with occurrence fields. |
| `@raawi-x/scanner` | `apps/scanner/src/services/__tests__/mission-12-4-occurrence-pipeline.test.ts` | Added Fixtures A–J regression suite covering all occurrence pipeline requirements. |

---

## 3. Verification Results

- **Builds:**
  - `pnpm --filter @raawi-x/core build` — passed (exit 0)
  - `pnpm --filter @raawi-x/rules build` — passed (exit 0)
  - `pnpm --filter @raawi-x/scanner build` — passed (exit 0)
  - `pnpm --filter @raawi-x/report-ui build` — passed (exit 0, Vite production bundle built)
- **Scanner Unit & Integration Suite (`pnpm --filter @raawi-x/scanner test -- run`):**
  - **39 passed (39)** test files, **315 passed (315)** tests (including `mission-12-4-occurrence-pipeline.test.ts` Fixtures A–J and `mission-12-1-unified-reporting.test.ts`).
- **Report UI Accessibility E2E (`pnpm test:report-ui:a11y`):**
  - **13 passed (20.5s)** Playwright + Axe-core tests across Overview, Entities, Websites, Scans, Findings, Arabic RTL, Scan Detail, Site Compare, and Unified Report views.
