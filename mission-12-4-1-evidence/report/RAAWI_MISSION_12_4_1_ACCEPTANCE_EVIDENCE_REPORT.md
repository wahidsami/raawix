# RAAWI X — MISSION 12.4.1 ACCEPTANCE EVIDENCE REPORT
## Occurrence-Level Implementation Acceptance & Evidence Validation

**Mission ID:** `RAAWI-MISSION-12.4.1`  
**Parent Mission:** `RAAWI-MISSION-12.4`  
**Branch:** `feature/semantic-core`  
**Reported Baseline Commit SHA:** `10df252611daf575030212f069e1476896629282`  
**Acceptance Decision:** `PASSED — READY FOR PO ACCEPTANCE`  
**Deployment Authorization:** NOT GRANTED (Awaiting PO Review)

---

## 1. Executive Summary

Independent end-to-end acceptance validation of Mission 12.4 was executed against controlled local HTML fixtures using the real `PageCapture` (Playwright Chromium), `@raawi-x/rules`, `UnifiedReportBuilder`, `renderHighlightedThumbnails`, `PDFTemplateRenderer`, `ExcelReportGenerator`, and `report-ui` production bundle.

During acceptance validation, three targeted defects were discovered and remediated:
1. **Sampling Budget Disclosure (`unified-report-builder.ts`):** Added explicit English and Arabic limitation disclosures (`limitationsEn` / `limitationsAr`) whenever `metadata.unevaluatedCount > 0` (e.g., 250 contrast / 200 focus budgets).
2. **Unique CSS Selectors & `lookupBbox` Matching (`packages/rules/src/wcag-rules.ts`):** Fixed `getSelector` (which previously returned `"input"` for two separate `<input>` controls in different `<div class="field-row">` containers) and separated `getSelectorSegment` so `getDomPath` matches `computedStyles.elementGeometry` 100%.
3. **Findings Workspace Auth Token Key (`apps/report-ui/src/pages/FindingsPage.tsx`):** Updated screenshot fetch to read `localStorage.getItem('raawix_token') || localStorage.getItem('token')`.

All acceptance criteria—including the primary 4-unlabeled-controls demonstration, individual highlighted screenshots, 5-contrast occurrences, 17-focusable elements (`2.4.7` and `2.4.13`), >250/>200 high-volume sampling disclosures, full-page/viewport coordinate accuracy, scoring parity, and EN/AR Dashboard/PDF/Excel parity—passed.

---

## 2. Full Commit SHA & 3. Branch / Remote Synchronization

- **Branch:** `feature/semantic-core` (tracking `origin/feature/semantic-core`)
- **Reported Baseline Commit SHA (40-char):** `10df252611daf575030212f069e1476896629282`
- **Remediations & Evidence Commit:** Recorded in Section 19 / final delivery output after push to `origin/feature/semantic-core`.
- **Safety Compliance:** No database migrations executed, no existing scan records mutated, no staging/production deployments or VPS/Coolify operations performed, and all unrelated user files preserved.

---

## 4. Exact Fixture Construction

1. `mission-12-4-1-evidence/fixtures/four-unlabeled-controls.html` — Four distinct form controls without accessible names (`<input type="text">`, `<select>`, `<textarea>`, `<input type="checkbox">`) in separate `.field-row` containers.
2. `mission-12-4-1-evidence/fixtures/five-contrast-targets.html` — Five distinct `<p class="c1">..p.c5>` elements with confirmed insufficient contrast (`2.12:1` to `2.65:1` vs `4.5:1`).
3. `mission-12-4-1-evidence/fixtures/focus-targets.html` — 17 controlled focusable elements (6 `:focus { outline }`, 3 `:focus { box-shadow }`, 2 `<a>` with outline, 6 `:focus { outline: none }`).
4. High-volume fixture (`275` low-contrast `<p>` elements + `220` `:focus { outline: none }` `<button>` elements) & Coordinate fixture (`2621px` tall page with fixed/sticky, top, scrolled `y=1871.44`, and boundary `x=1000, y=2471.44` inputs).

---

## 5. Actual Scanner Output & 6. Occurrence Counts and IDs

For `scan_m1241_four_controls` (`four-unlabeled-controls.html`):
- **Raw `wcag-4.1.2` rule evaluations:** `1` (`status: "fail"`, `evidenceCount: 4`)
- **`UnifiedScanReport` `4.1.2` occurrences:** `4` (`failedOccurrences: 4`, `uniqueOccurrenceIds: 4`)
- **Occurrence IDs:**
  - `WC-001-004-OCC-001-9d29c9` (`EV-0001`)
  - `WC-001-004-OCC-002-ccaa4c` (`EV-0002`)
  - `WC-001-004-OCC-003-7ecec3` (`EV-0003`)
  - `WC-001-004-OCC-004-58e44b` (`EV-0004`)
- **Artifacts:** `raw/rule-results.json`, `raw/unified-scan-report.json`, `raw/occurrence-manifest.json`.

---

## 7. Individual Selectors & 8. Bounding-Box Details

| Occurrence ID | Selector | Bounding Box (`document-css-pixels`) | Evidence ID |
|---|---|---|---|
| `WC-001-004-OCC-001-9d29c9` | `main > form > div.field-row:nth-of-type(1) > input` | `x: 49, y: 107.44, 338x34` (`1280x720`) | `EV-0001` |
| `WC-001-004-OCC-002-ccaa4c` | `main > form > div.field-row:nth-of-type(2) > select` | `x: 49, y: 199.44, 320x36` (`1280x720`) | `EV-0002` |
| `WC-001-004-OCC-003-7ecec3` | `main > form > div.field-row:nth-of-type(3) > textarea` | `x: 49, y: 293.44, 338x69` (`1280x720`) | `EV-0003` |
| `WC-001-004-OCC-004-58e44b` | `main > form > div.field-row:nth-of-type(4) > input` | `x: 53, y: 427.44, 13x13` (`1280x720`) | `EV-0004` |

Coordinate accuracy across `coordinate-cases.html` (`1280x2621` full-page vs `1280x720` viewport) confirmed `input.sticky-input` (`y: 8`), `input.top-input` (`y: 111.44`), `input.scrolled-input` (`y: 1871.44`), and `input.edge-input` (`x: 1000, y: 2471.44`) all within `1280x2621`, with zero hardcoded `720px` assumptions.

---

## 9. Screenshot Association Verification

Validated in `verification/evidence-integrity.json`:
- Source screenshot `evidence/source-page.png`: valid PNG, `1280x720`, SHA-256 `5890d0a0aa67593b82e46fed45450a4044d9ed55bc514147ecb1473ba2eb0de9`.
- Four individual highlighted PNGs (`evidence/occurrence-001.png` .. `occurrence-004.png`): all valid `320x180` PNGs, **4 distinct SHA-256 hashes**, all 4 bounding boxes `withinSourceBounds: true`.

---

## 10. Dashboard & 11. Findings Workspace Results

- **Dashboard Technical View (`dashboard/technical-occurrences-en.png`, `dashboard/technical-occurrences-ar.png`):** All 4 occurrence IDs visible, Collapse All / Expand All verified, occurrence search verified.
- **Findings Workspace (`dashboard/findings-workspace.png`):** `GET /api/findings` returned `4` independently discoverable occurrence items (`db-finding-4-OCC-001-9d29c9` .. `004-58e44b`) with all 4 selectors preserved.

---

## 12. PDF and Excel Verification

- **PDF (`pdf/report-en.pdf` 201,959 bytes, `pdf/report-ar.pdf` 298,887 bytes, + `pdf/rendered-previews/`):** All 4 occurrence IDs and all 4 selectors present in both EN and AR PDFs.
- **Excel (`excel/report-en.xlsx`, `excel/report-ar.xlsx`):** `Finding Occurrences` / `تكرارات النتائج الفردية` contains 4 separate `4.1.2` rows with exact `occurrenceId`, `selector`, `Fail` status, and `EV-0001`..`EV-0004` visual evidence references.
- Full cross-surface parity recorded in `verification/occurrence-parity.json`.

---

## 13. Scoring Comparison

Recorded in `verification/scoring-regression.json`:
- Pre-Mission 12.4 rule-level scores vs Post-Mission 12.4 `UnifiedScanReport.scores`: **`exactMatch: true`** (`scoreA: 91.67`, `scoreAA: 100`, `scoreAAA: 83.33`, `needsReviewRate: 7.14`, `aCounts.total: 12`, `failed: 1`, `totalRules: 28`).
- The 4 occurrences under `4.1.2` did NOT inflate the rule-level WCAG scoring denominator.

---

## 14. Sampling Coverage (Demonstrations C, D & High-Volume)

Recorded in `verification/sampling-coverage.json`:
- **Demonstration C (5 Contrast Targets):** `1.4.3` returned `fail` with 5 individual occurrences (`p.c1`..`p.c5`), individual RGB colors, contrast ratios, `requiredRatio: 4.5`, and `document-css-pixels` bounding boxes.
- **Demonstration D (17 Focusable Elements):** `sampledTotal: 17`, `passedInSample: 11`, `failedInSample: 6`, `wcag247FailedOccurrences: 6`; `2.4.13` returned `needs_review` with 17 target-level evaluations.
- **High-Volume (`>250` contrast, `>200` focus):**
  - Contrast: `totalEligible: 496`, `evaluatedCount: 250`, `unevaluatedCount: 246`, `confirmedFailures: 249`.
  - Focus: `totalEligible: 220`, `evaluatedCount: 200`, `unevaluatedCount: 20`, `confirmedFailures: 200`.
  - Both `limitationsEn` and `limitationsAr` explicitly disclose the exact evaluated vs unevaluated counts.

---

## 15. Historical Compatibility

Verified in `mission-12-4-occurrence-pipeline.test.ts` (Fixture H): historical findings with empty `evidenceJson` emit a single preserved finding occurrence with `isHistoricalFallback: true`, `boundingBox: null`, and explicit `unavailableReason: "Historical evidence — individual target coordinates unavailable"` without fabricating coordinates.

---

## 16. Performance Observations

High-volume DOM capture + stabilization for 496 contrast candidates and 220 focusable buttons completed in `35,660ms` (with computed-style evaluation taking `208ms`). Finite budgets (250 contrast, 200 focus) keep per-page evaluation bounded while explicitly disclosing unevaluated counts.

---

## 17. Test Results

Saved in `verification/test-results.txt`:
- `@raawi-x/core`, `@raawi-x/rules`, `@raawi-x/scanner`, `@raawi-x/report-ui` builds: all exited `0`.
- `pnpm --filter @raawi-x/scanner test -- run`: **39 passed (39)** test files, **315 passed (315)** tests.
- `pnpm test:report-ui:a11y`: **13 passed** Playwright + Axe-core E2E tests.

---

## 18. Known Limitations

- `wcag-2.4.7` continues to use a 70% pass-rate rule-level threshold (`passRate >= 0.7` returns rule-level `pass`); when `< 70%` pass, all failing targets are emitted as individual occurrences.
- Contrast (`250`) and focus (`200`) per-page evaluation caps remain active and are explicitly disclosed in `methodology.limitationsEn` / `limitationsAr`.

---

## 19. Final Acceptance Recommendation

**`PASSED — READY FOR PO ACCEPTANCE`**

All Mission 12.4 occurrence-level requirements are verified end-to-end across raw rule evaluation, `UnifiedScanReport`, highlighted visual evidence, Dashboard Technical View, Findings Workspace, PDF (EN/AR), Excel (EN/AR), scoring parity, and high-volume sampling disclosure.
