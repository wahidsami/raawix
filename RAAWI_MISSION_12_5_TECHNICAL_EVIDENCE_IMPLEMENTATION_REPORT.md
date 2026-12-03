# RAAWI-MISSION-12.5 — Technical Evidence & Developer Diagnostics Layer

**Mission ID:** `RAAWI-MISSION-12.5`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Starting Baseline SHA:** `87af9eb09e338c9120ec131c71481f4b393292ef`  
**Database Migrations:** None (Zero Prisma schema or database changes)  
**Deployment Authorization:** Not granted (No Coolify/VPS/staging deployment performed)

---

## 1. Executive Summary

Mission 12.5 introduces the **Technical Evidence & Developer Diagnostics Layer** across the entire Raawi X occurrence-level reporting pipeline (`@raawi-x/core`, `@raawi-x/rules`, `@raawi-x/scanner`, `@raawi-x/report-ui`, PDF export, and Excel export). Every `UnifiedFindingOccurrence` now carries a canonical `technicalEvidence?: TechnicalEvidenceBundle | null` payload that clearly separates:

- **Rendered Runtime DOM** (`sourceType: 'runtime-dom'`),
- **Browser-Computed Accessibility & Style Properties** (`computed-dom` / `browser-computed`),
- **Deterministic Measurements & Evaluation Traces**,
- **Illustrative Remediation Examples** (`exampleType: 'illustrative-fix'` with explicit disclaimer), and
- **Original Application Source Mapping** (`available: false`, `'Original application source mapping unavailable'`).

---

## 2. Canonical `TechnicalEvidenceBundle` Schema (`@raawi-x/core`)

Implemented in `packages/core/src/technical-evidence.ts` and exported from `packages/core/src/index.ts`, with `technicalEvidence?: TechnicalEvidenceBundle | null` attached to `UnifiedFindingOccurrence` in `packages/core/src/unified-report.ts`:

- `evidenceBundleId` (`TEB-${occurrenceId}`)
- `occurrenceId`, `findingId`, `scanId`, `pageId`, `capturedAt`, `captureContext`
- `domEvidence` (`DOMEvidence`: `targetSelector`, `domPath`, `elementTag`, `renderedHtmlSnippet`, `attributes`, `boundingBox`, `sourceType: 'runtime-dom'`, `captureTimestamp`)
- `accessibilityEvidence` (`AccessibilityEvidence`: `role`, `accessibleName`, `accessibleDescription`, `focusable`, `tabIndex`, `namingMechanism`, `evaluatedMechanisms`, `computedBy`, `verificationStatus`)
- `computedStyles` (`ComputedStyleEvidence`: `color`, `backgroundColor`, `backgroundStack`, `fontSize`, `fontWeight`, `outline`, `border`, `boxShadow`, `display`, `visibility`, `opacity`, `computedBy: 'browser-computed'`)
- `measurements` (`MeasurementEvidence`: `contrastRatio`, `requiredRatio`, `isLargeText`, `focusIndicatorAreaPx`, `focusIndicatorContrast`, `targetWidthPx`, `targetHeightPx`, `lineHeight`, `fontSizePx`)
- `interactionTrace` (`InteractionTrace`: ordered `steps[]` with `action`, `targetSelector`, `expected`, `observed`, `result`, `screenshotEvidenceId`, `timestamp`)
- `remediation` (`RemediationEvidence`: `explanation`, `recommendedApproach`, `exampleCode` with `exampleType: 'illustrative-fix'` & disclaimer, `applicableConditions`)
- `sourceMapping` (`SourceMappingEvidence`: `available: false`, `reason: 'Original application source mapping unavailable'`)
- `provenance` (`EvidenceProvenance`: `domEvidence: 'observed'`, `accessibilityEvidence: 'computed'`, `computedStyles: 'computed'`, `measurements: 'computed'`, `interactionTrace: 'observed'`, `remediation: 'recommended'`, `sourceMapping: 'source-mapped'`)
- `completeness`: `'full' | 'partial' | 'historical-fallback'`

---

## 3. Evidence Provenance & Honest Epistemic Boundaries

Every layer in `TechnicalEvidencePanel`, PDF, and Excel enforces explicit provenance:

1. **Observed (`مرصود`):** Runtime DOM snippet, safe attributes, bounding box, and interaction/evaluation trace steps captured from the rendered browser DOM.
2. **Computed (`محسوب`):** Accessible role/name/naming mechanism (`computed-dom`), computed CSS styles (`browser-computed`), WCAG contrast ratio (`contrastRatio` vs `requiredRatio`), and focus indicator geometry.
3. **Recommended (`توصية مقترحة`):** Criterion-specific remediation explanation and `illustrative-fix` HTML/CSS example explicitly labeled *"Illustrative remediation example — not original website source code."*
4. **Source-mapped (`مربوط بالمصدر`):** Explicitly marked `available: false` with *"Original application source mapping unavailable"* because Raawi X scans rendered runtime DOM rather than repository source files.
5. **Historical Fallback (`partial` / `historical-fallback`):** Pre-Mission 12.5 persisted findings without enriched runtime metadata receive a clear completeness notice and omit fabricated metrics.

---

## 4. Sensitive-Value Redaction & Safe Attribute Extraction

Implemented in `redactSensitiveHtmlSnippet` and `extractSafeAttributes` in `packages/core/src/technical-evidence.ts` and wired into:

- `packages/rules/src/wcag-rules.ts` (`wcag412Rule`)
- `apps/scanner/src/crawler/computed-styles-capture.ts` (`focus` and `contrast` `htmlSnippet`s)
- `apps/scanner/src/services/unified-report-builder.ts` (all occurrences + historical fallback)

Behavior verified by Fixtures A–L:
- `<input type="password" value="secret">` -> `value="[REDACTED]"`
- Attributes matching `token`, `auth`, `secret`, `jwt`, `session`, `bearer`, `api-key`, `password` -> `[REDACTED]`
- `data-secret` / `data-token` / `data-auth` -> `[REDACTED]`
- Safe attributes (`id`, `class`, `type`, `name`, `role`, `aria-*`, `alt`, `href`, `tabindex`) preserved cleanly; long attributes truncated safely.

---

## 5. Criterion-Specific Diagnostic Enrichment

`buildTechnicalEvidenceBundle` produces tailored diagnostics and `InteractionTrace` steps across the core Bad DOM & WCAG criteria:

- **WCAG 4.1.2 (Name, Role, Value):** `role`, `accessibleName`, `namingMechanism`, `evaluatedMechanisms` (`label[for]`, `wrapping <label>`, `aria-label`, `aria-labelledby`), plus `<label>` / `aria-label` illustrative example.
- **WCAG 1.1.1 (Non-text Content):** `role: 'img'`, `alt` / `aria-label` inspection trace, plus descriptive `alt="..."` / `alt=""` decorative illustrative example.
- **WCAG 1.4.3 (Contrast Minimum):** `contrastRatio`, `requiredRatio`, `isLargeText`, `color`, `backgroundColor`, `backgroundStack`, `fontSize`, `fontWeight`, plus foreground/background contrast fix example.
- **WCAG 2.4.7 (Focus Visible) & WCAG 2.4.13 (Focus Appearance):** `focusable`, `outline`, `border`, `boxShadow`, `focusIndicatorAreaPx`, `focusIndicatorContrast`, keyboard `Tab` focus trace (`observed` vs `expected`), and `:focus-visible` illustrative CSS example.
- **WCAG 2.4.4 (Link Purpose):** Accessible link text evaluation trace and descriptive link text / `aria-label` illustrative example.

---

## 6. Scanner, Report Builder & Findings API Integration

- `apps/scanner/src/services/unified-report-builder.ts`: Attaches `technicalEvidence` to every actionable occurrence in `buildUnifiedScanReport`, including `isHistoricalFallback: true` records, and redacts `domSnippet` before assembly.
- `apps/scanner/src/api/dashboard.ts`: `expandFindingToWorkspaceOccurrences` attaches `technicalEvidence` to each occurrence returned by `GET /api/findings`, preserving full occurrence diagnostics in the Findings Workspace without DB migrations.

---

## 7. Dashboard Technical View & Findings Workspace UI (`@raawi-x/report-ui`)

- Created `apps/report-ui/src/components/TechnicalEvidencePanel.tsx`:
  - Bilingual **EN / AR RTL** support with `dir="ltr"` isolated code blocks for HTML snippets, CSS selectors, style tokens, and illustrative examples.
  - Provenance badges (`Observed`, `Computed`, `Recommended`, `Source-mapped` / `مرصود`, `محسوب`, `توصية مقترحة`, `مربوط بالمصدر`).
  - Five structured tabs: **Diagnosis & A11y**, **Rendered DOM**, **Styles & Metrics**, **Evaluation Trace**, **Remediation**.
  - One-click **Copy ID**, **Copy Selector**, **Copy DOM Snippet**, and **Copy Example** actions.
  - Explicit `Original application source mapping unavailable` notice and `historical-fallback` completeness banner.
- Integrated into `apps/report-ui/src/components/UnifiedScanReportView.tsx` (`Diagnostics` / `الأدلة التقنية` toggle per occurrence row).
- Integrated into `apps/report-ui/src/pages/FindingsPage.tsx` (Occurrence Detail Panel) and typed in `apps/report-ui/src/lib/api.ts`.

---

## 8. PDF & Excel Export Integration

- **PDF (`apps/scanner/src/services/unified-pdf-builder.ts`):** Detailed occurrence rows now render concise, localized technical evidence lines: `Rendered DOM:` / `DOM المرصود:` (`ltr-inline`), `A11y:` (role/name), `Measured:` (contrast ratio / focus metrics), `Illustrative Fix:`, and `Provenance:`.
- **Excel (`apps/scanner/src/services/excel-report-generator.ts`):** Added dedicated **`Technical Evidence`** / **`الأدلة التقنية`** worksheet with 18 structured columns (`Occurrence ID`, `WCAG`, `Rule ID`, `Status`, `Severity`, `Selector`, `Tag`, `Rendered DOM Snippet`, `Role`, `Accessible Name`, `Naming Mechanism`, `Contrast Ratio`, `Required Ratio`, `Focus / Outline`, `Evaluation Trace Summary`, `Illustrative Remediation`, `Completeness`, `Source Mapping`), RTL sheet view for Arabic, and `autoFilter`.

---

## 9. Build Verification

All four workspace packages built cleanly with exit code `0`:

| Package | Command | Result |
| :--- | :--- | :--- |
| `@raawi-x/core` | `pnpm --filter @raawi-x/core build` | Exited 0 |
| `@raawi-x/rules` | `pnpm --filter @raawi-x/rules build` | Exited 0 |
| `@raawi-x/scanner` | `pnpm --filter @raawi-x/scanner build` | Exited 0 |
| `@raawi-x/report-ui` | `pnpm --filter @raawi-x/report-ui build` | Exited 0 (`✓ built in 4.32s`) |

---

## 10. Automated Test Results

### 10.1 Scanner Unit & Regression Suite (`mission-12-5-technical-evidence.test.ts`, Fixtures A–L)
- Command: `pnpm --filter @raawi-x/scanner test -- run`
- Result: **41 passed (41)** test files, **328 passed (328)** tests (0 failures, 0 skipped).
- Covered fixtures:
  - **Fixture A:** WCAG 4.1.2 unlabeled control diagnostics & `namingMechanism: 'none'`
  - **Fixture B:** WCAG 1.1.1 missing `alt` diagnostics & `role: 'img'`
  - **Fixture C:** WCAG 1.4.3 contrast ratio, required ratio, and alpha-composited `backgroundStack`
  - **Fixture D:** WCAG 2.4.7 & 2.4.13 focus suppression (`outline: none`) trace & CSS properties
  - **Fixture E:** WCAG 2.4.4 ambiguous link diagnostics
  - **Fixture F:** Password & sensitive token/auth attribute redaction (`[REDACTED]`)
  - **Fixture G:** Provenance & `sourceMapping.available === false` invariants
  - **Fixture H:** Historical fallback completeness (`historical-fallback`) without fabricated metrics
  - **Fixture I:** PDF template technical evidence output (EN & AR)
  - **Fixture J:** Excel `Technical Evidence` / `الأدلة التقنية` worksheet generation (EN & AR)
  - **Fixture K:** `buildUnifiedScanReport` end-to-end occurrence bundle attachment
  - **Fixture L:** `redactSensitiveHtmlSnippet` & `extractSafeAttributes` edge cases

### 10.2 Report UI Playwright + Axe-Core Accessibility Suite
- Command: `pnpm test:report-ui:a11y`
- Result: **13 passed (13)** Playwright + Axe-core specs in `21.0s` (0 critical WCAG 2.1/2.2 AA violations across Overview, Entities, Sites, Scans, Findings, Arabic RTL, Scan Detail, Modals, Unified Report, and Screenshot Evidence).

---

## 11. Bad DOM Demonstration Artifacts (`mission-12-5-evidence/`)

Generated read-only against `https://bad-demo.unifinitylab.com/` (no staging DB mutation):

- [technical-evidence-sample.json](file:///d:/Waheed/RaawiX/mission-12-5-evidence/technical-evidence-sample.json) — 60 total occurrences, 6 representative Bad DOM diagnostic bundles (`4.1.2`, `1.1.1`, `1.4.3`, `2.4.7`, `2.4.13`, `2.4.4`)
- [dashboard-diagnostics-en.png](file:///d:/Waheed/RaawiX/mission-12-5-evidence/dashboard-diagnostics-en.png) — English Technical View with expanded `TechnicalEvidencePanel`
- [dashboard-diagnostics-ar.png](file:///d:/Waheed/RaawiX/mission-12-5-evidence/dashboard-diagnostics-ar.png) — Arabic RTL Technical View with expanded `TechnicalEvidencePanel`
- [report-en.pdf](file:///d:/Waheed/RaawiX/mission-12-5-evidence/report-en.pdf) — English Unified PDF (`1,547,989` bytes)
- [report-ar.pdf](file:///d:/Waheed/RaawiX/mission-12-5-evidence/report-ar.pdf) — Arabic Unified PDF (`1,721,091` bytes)
- [report-en.xlsx](file:///d:/Waheed/RaawiX/mission-12-5-evidence/report-en.xlsx) — English Excel workbook with `Technical Evidence` sheet
- [report-ar.xlsx](file:///d:/Waheed/RaawiX/mission-12-5-evidence/report-ar.xlsx) — Arabic Excel workbook with `الأدلة التقنية` sheet

---

## 12. Changed Files Inventory

- `packages/core/src/technical-evidence.ts` (new)
- `packages/core/src/index.ts` (modified)
- `packages/core/src/unified-report.ts` (modified)
- `packages/rules/src/wcag-rules.ts` (modified)
- `apps/scanner/src/crawler/computed-styles-capture.ts` (modified)
- `apps/scanner/src/services/unified-report-builder.ts` (modified)
- `apps/scanner/src/api/dashboard.ts` (modified)
- `apps/scanner/src/services/unified-pdf-builder.ts` (modified)
- `apps/scanner/src/services/excel-report-generator.ts` (modified)
- `apps/scanner/src/services/__tests__/mission-12-5-technical-evidence.test.ts` (new)
- `apps/report-ui/src/components/TechnicalEvidencePanel.tsx` (new)
- `apps/report-ui/src/components/UnifiedScanReportView.tsx` (modified)
- `apps/report-ui/src/pages/FindingsPage.tsx` (modified)
- `apps/report-ui/src/lib/api.ts` (modified)
- `tasks/todo.md` (modified)
- `mission-12-5-evidence/*` (new demonstration artifacts)
- `RAAWI_MISSION_12_5_TECHNICAL_EVIDENCE_IMPLEMENTATION_REPORT.md` (new)
