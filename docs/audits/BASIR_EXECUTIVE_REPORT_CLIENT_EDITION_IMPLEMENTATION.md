# BASIR-EXECUTIVE-REPORT-CLIENT-EDITION-01
## Complete Client-Facing Accessibility Audit Report Redesign

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Date:** 2026-12-05

---

## 1. Executive Report Architecture: Before & After

| Aspect | Before | After |
|---|---|---|
| **Page Orientation** | A4 Portrait (`210mm × 297mm`) | **A4 Landscape (`297mm × 210mm`)** for `profile: 'executive'` (`technical` preserved as A4 Portrait) |
| **KPI Metrics** | `Actionable Rule Groups` (per-page `(page, rule)` count) | **Unique Issue Patterns**, **Total Finding Occurrences**, **Affected Pages** |
| **Summary Table** | `Priority Rule Groups Summary` iterated per-page `Finding` rows (repeating identical issues across pages without page URLs) | **Consolidated Accessibility Issues Summary** grouped by canonical `issuePatternKey` (`ruleId + wcagId + status + normalized diagnostic + normalized remediation`) |
| **Detailed Findings** | Absent from Executive PDF (only up to 6 representative cards) | **Detailed Accessibility Findings** continuous HTML `<table>` covering **all** eligible occurrences with no arbitrary limit |
| **Visual Evidence** | Max 12 target crops, no clickable links, local disk only | Unlimited Executive target crops, clickable thumbnail + `View Evidence` expiring token URL, durable PostgreSQL `PublicAssessmentEvidenceArtifact` storage |
| **Arabic Typography** | CSS comment claimed Cairo, but rendered `Noto Naskh Arabic` | **Cairo** (`Cairo-Regular.woff2`, `Cairo-Bold.woff2`) embedded as base64 `@font-face` and applied to `[dir="rtl"]` |

---

## 2. New Report Structure & Page Orientation

- **Page Orientation:** `unified-pdf-builder.ts` sets `landscape: 'true'`, `pageWidth: '297mm'`, `pageMinHeight: '210mm'`, and `@page { size: A4 landscape; margin: 14mm 12mm 16mm 12mm; }` for `profile === 'executive'`. `profile === 'technical'` retains A4 Portrait (`210mm × 297mm`).
- **Sections in Order:**
  1. **Section 1 — Cover Page:** Basir / Raawi X logo, `Accessibility Assessment Report`, `{{subtitle}}`, Website/Domain, Organization/Entity (omitted when unavailable; no `Unknown Entity` or raw `N/A`), Property, Assessment Date, Scan Reference, Standard (`WCAG 2.2`), Target (`Level AA`), Report Profile (`Executive`).
  2. **Section 2 — Executive Overview:** Narrative, Evaluation Scope & Methodology, WCAG A/AA/AAA & Needs Review cards, Severity distribution, Limitations/disclaimer, and corrected KPIs (**Unique Issue Patterns**, **Total Finding Occurrences**, **Affected Pages**).
  3. **Section 3 — Consolidated Accessibility Issues Summary (Table 1):** `Priority`, `WCAG Criterion`, `Accessibility Issue`, `Severity`, `Total Occurrences`, `Affected Pages`, plus explanatory note.
  4. **Section 4 — Detailed Accessibility Findings (Table 2):** Continuous table (no cards) with `Reference`, `WCAG Criterion`, `Severity / Status`, `Issue & Description`, `Location` (full URL, page `#N`, detected language or localized `Not detected`, CSS selector), `Recommended Solution`, and `Visual Evidence`.
  5. **Section 5 — Recommendations and Remediation Priorities:** Prioritized recommendations linked to `PAT-xxx` pattern IDs.
  6. **Section 6 — Conclusion and Next Steps:** Overall outcome, top 3 priority areas, recommended next steps, and explicit automated-scan scope disclaimer.

---

## 3. Canonical Consolidated Issue Grouping Algorithm

Implemented in `packages/core/src/unified-report.ts` (`buildIssuePatternKey` & `consolidateIssuePatterns`):
- **Pattern Key:** `${ruleId}::${wcagId || 'none'}::${status}::${normalizePatternText(diagnostic)}::${normalizePatternText(recommendedAction)}`.
- **Guarantees:**
  - Identical issue patterns across multiple pages consolidate into **1 row** with accurate `totalOccurrences` and distinct `affectedPages`.
  - Different issues sharing the same `wcagId` (e.g. `wcag-4.1.2-button-name` vs `wcag-4.1.2-input-label`) remain **separate rows**.
  - `fail` and `needs_review` are never merged.
  - Underlying `findingIds`, `occurrenceIds`, `affectedPageNumbers`, and `affectedPageUrls` are preserved.

---

## 4. Visual Evidence, Storage & Security

- **Prisma Model & Migration:** Added `PublicAssessmentEvidenceArtifact` (`apps/scanner/prisma/schema.prisma` + `apps/scanner/prisma/migrations/20261205140000_public_evidence_durable_storage/migration.sql`) storing page screenshots (`BYTEA`, `sha256`, `sizeBytes`, `@@unique([scanId, pageNumber])`) linked to `PublicAssessmentRequest.id`.
- **Persistence & Fallback:** `exportScanPdfBuffer()` persists page screenshots to `PublicAssessmentEvidenceArtifact` when available on disk and retrieves from PostgreSQL if local disk was wiped across restarts.
- **Secure Access (`GET /api/public/assessments/evidence/:token`):** Protected by the request's 7-day expiring SHA-256 `downloadTokenHash`, scoped strictly to `request.scanId` (cross-scan requests return `403`), renders full-resolution annotated PNGs (`renderFullResolutionAnnotatedScreenshot` in `thumbnail-highlighter.ts`) with `Cache-Control: private, no-store`. Embedded PDF thumbnails (`data:image/png;base64,...`) remain visible even after the 7-day link expires.

---

## 5. Arabic & English Typography / Localization

- Bundled `Cairo-Regular.woff2` and `Cairo-Bold.woff2` into `apps/scanner/assets/fonts/` and embedded them in `apps/scanner/src/utils/pdf-embedded-fonts.ts`.
- `[dir="rtl"], [dir="rtl"] *` in `report-template.html` uses `'Cairo', 'Noto Naskh Arabic', 'Noto Sans', sans-serif !important;`.
- All URLs, CSS selectors, WCAG IDs, and reference IDs retain `.ltr-inline` / `.url-wrap` (`direction: ltr; unicode-bidi: isolate;`).
- Replaced raw `'N/A'` / `'Unknown Entity'` cover fallbacks with localized alternatives (`غير متوفر` / `Not Available`, `غير محدد` / `Not detected`).

---

## 6. Compatibility & Verification

- **Technical PDF:** Preserved A4 Portrait orientation and `.occ-card` layout (`profile: 'technical'`). Added `visionFindings` and `agentFindings` to `pages.include` in `pdf-export.ts`.
- **Excel & Public Delivery:** Existing 8-sheet Excel workbook and `BASIR-RESEND-IDEMPOTENCY-REPAIR-01` email pipeline remain intact. Public visitors receive only Executive PDF + Excel.
- **Automated Tests:**
  - `@raawi-x/core` build (`tsc -b`): exited `0`.
  - `@raawi-x/scanner` build (`tsc -b && copy-static-assets.mjs`): exited `0`.
  - `@raawi-x/scanner` Vitest (`9` files, `50` tests): `50` passed (`0` failed, `0` skipped), including `executive-report-client-edition.test.ts` (Playwright PDF rendering + `pdf-lib` A4 landscape/portrait dimension verification).
  - **Multi-Page PDF & Link Annotation Verification (`verify_exec_pdfs_complete.mjs`, 20 occurrences across 4 pages):**
    - **Executive PDF (EN):** `8` pages, all A4 Landscape (`841.92 × 594.96` pt), `40` clickable PDF link annotations (`20` thumbnails + `20` `View Evidence` links).
    - **Executive PDF (AR):** `8` pages, all A4 Landscape (`841.92 × 594.96` pt), `40` clickable PDF link annotations.
    - **Technical PDF (EN):** `8` pages, all A4 Portrait (`594.96 × 841.92` pt).
  - Visual PNG inspection of rendered EN & AR Executive PDF tables (`exec-preview-en.png`, `exec-preview-ar.png`) via Playwright Chromium confirmed Cairo Arabic rendering, RTL table ordering, LTR URL/selector isolation, and zero clipping/overlap.
  - Note on `task-21818` (`verify_public_assessments_ui.mjs`): its Playwright EN/AR assertions completed with `ALL PLAYWRIGHT EN/AR ASSERTIONS PASSED`; the lingering `vite preview` child process was cleanly terminated with `manage_task` so no background tasks remain running.

---

## 7. Changed Files

1. `packages/core/src/unified-report.ts`
2. `apps/scanner/assets/fonts/Cairo-Regular.woff2`
3. `apps/scanner/assets/fonts/Cairo-Bold.woff2`
4. `apps/scanner/prisma/schema.prisma`
5. `apps/scanner/prisma/migrations/20261205140000_public_evidence_durable_storage/migration.sql`
6. `apps/scanner/src/utils/pdf-embedded-fonts.ts`
7. `apps/scanner/src/utils/thumbnail-highlighter.ts`
8. `apps/scanner/src/services/public-report-storage.ts`
9. `apps/scanner/src/services/public-assessment-service.ts`
10. `apps/scanner/src/services/pdf-template-renderer.ts`
11. `apps/scanner/src/services/unified-pdf-builder.ts`
12. `apps/scanner/src/templates/report-template.html`
13. `apps/scanner/src/api/pdf-export.ts`
14. `apps/scanner/src/api/public-assessment.ts`
15. `apps/scanner/src/services/executive-report-client-edition.test.ts`
16. `docs/audits/BASIR_EXECUTIVE_REPORT_CLIENT_EDITION_IMPLEMENTATION.md`

---

## 8. Migration & Deployment Instructions

1. Deploy `@raawi-x/scanner` (API + Worker) from `feature/semantic-core`.
2. Ensure `prisma migrate deploy` applies `20261205140000_public_evidence_durable_storage` (additive `CREATE TABLE "PublicAssessmentEvidenceArtifact"`).
3. Wait for Product Owner redeployment confirmation before live acceptance testing.
