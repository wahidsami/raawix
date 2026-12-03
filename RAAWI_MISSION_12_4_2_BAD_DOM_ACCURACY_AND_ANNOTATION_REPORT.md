# RAAWI X — MISSION 12.4.2 REPORT
## Bad DOM Ground-Truth Accuracy Audit & Visual Evidence Annotation Calibration

**Mission ID:** `RAAWI-MISSION-12.4.2`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline Commit SHA:** `bea4518825d90a4be94952fe21221ba23846c351`  
**Deployment Authorization:** NOT GRANTED

---

## 1. Executive Summary

An independent ground-truth accuracy audit was conducted against the exact source HTML/CSS of `https://bad-demo.unifinitylab.com/` (*Demonstration Lab — Page B: Bad DOM (9 Documented Defects)*), alongside root-cause calibration of the Report UI screenshot annotation pointer.

### Key Findings & Remediations
1. **Contrast Alpha-Compositing False Positive Fixed (`#lang-toggle-btn`):** The pre-fix scan reported `1.00:1` (`rgb(255,255,255)` on `rgba(255,255,255,0.08)`). Ground truth confirmed `#lang-toggle-btn` sits inside `div.site-header` (`#0f172a`), producing an effective composited background of `rgb(34, 42, 59)` and **`14.36:1`** contrast (PASS). Fixed `computed-styles-capture.ts` and `packages/rules/src/utils/contrast.ts` to composite translucent layers bottom-up.
2. **WCAG 2.4.7 Conformance Level Corrected (`A` → `AA`):** Fixed `wcag-metadata.ts` (`@raawi-x/core`), `wcag-rules.ts` (`@raawi-x/rules`), and `wcag-rule-registry.ts` (`@raawi-x/scanner`) so `2.4.7` is always Level `AA` even when reading historical DB records.
3. **2.4.13 Conditional Focus Appearance:** Stopped emitting 17 redundant `needs_review` records when `hasVisibleIndicator: false` across all sampled elements (already failed under `2.4.7`), reserving `2.4.13` target-level review for targets that actually exhibit a focus indicator.
4. **Selector Uniqueness Fixed (`29/29` Single-Match):** Updated `computed-styles-capture.ts` `getSelector` to use ancestor-qualified `:nth-of-type` paths so selectors like `a.btn` and `a.btn.btn-secondary` resolve to `1` exact DOM element (`allUniqueSingleMatch: true`).
5. **Screenshot Evidence Pointer Calibrated:** Fixed `ScanDetailPage.tsx` and `FindingsPage.tsx` modal annotations to use `whitespace-nowrap w-max`, transparent fill (`bg-transparent`) with crisp `border-2 border-red-600`, shrink-to-fit `inline-block` image wrapper, and boundary-aware top/bottom/right-edge label placement (`EV-xxxx · WCAG x.x.x`).
6. **Count Semantics Clarified (`All` vs `Issues & Review` vs Unique DOM Targets):** Added explicit UI summary showing criterion occurrence records vs unique physical DOM targets vs rule evaluations.

---

## 2. Scan ID & Original Snapshot Reference

- **Target URL:** `https://bad-demo.unifinitylab.com/` (*Demonstration Lab — Page B: Bad DOM (9 Documented Defects)*)
- **Original Reported Counts:** 47 `Issues & Review` / 60 `All` (`4`×4.1.2, `1`×1.1.1, `5`×1.4.3, `17`×2.4.7, `17`×2.4.13, `3`×2.4.4).
- **Read-Only Ground-Truth Snapshot:** Captured live HTML/CSS (`28,973` bytes) from `https://bad-demo.unifinitylab.com/` without mutating any existing DB scan records or creating live staging scans.
- **Post-Fix Verification Snapshot:** `scan_bad_demo_m1242` in `mission-12-4-2-evidence/occurrence-accuracy-manifest.json`.

---

## 3. Bad DOM Ground-Truth Inventory (Documented Source Defects)

- **D-03 (WCAG 4.1.2, Level A):** `#bad-name-input`, `#bad-email-input`, `#bad-program-select`, `#bad-consent` — visual `<span class="fake-label">` / `<span>`, `associatedLabelsCount: 0`, `ariaLabel: null`, `ariaLabelledby: null`, `title: null`, `placeholder: null`. Objectively testable -> `fail` (4 occurrences).
- **D-09 (WCAG 1.1.1, Level A):** `#fix-hero-img` (`<img id="fix-hero-img" src="/hero-service.png" width="720" ...>`) — informative hero image with **no `alt` attribute** (script explicitly removes `alt` unless `data-raawi-remediated-alt`). Objectively testable -> `fail` (1 occurrence).
- **D-07 (WCAG 1.4.3, Level AA):**
  - `.hero-lead`: `#94a3b8` on `#ffffff`/`#f8fafc` (~2.54:1 < 4.5:1) -> `fail`.
  - `.btn` (`--primary: #0d9488`, `color: #ffffff`, `0.95rem` `600`): ~3.74:1 < 4.5:1 -> `fail` (2 `a.btn` links + 1 `button.btn` / `div.btn`).
  - Footer subtext `<p style="color:#64748b">` on `div.site-footer` (`#0f172a`): ~3.75:1 < 4.5:1 -> `fail`.
  - `#lang-toggle-btn` (`rgba(255,255,255,0.08)` over `#0f172a`, `color: #ffffff`): **14.36:1** -> **PASS** (pre-fix `1.00:1` was a **false positive**).
- **D-08 (WCAG 2.4.7, Level AA):** Global CSS `a:focus, button:focus, input:focus, select:focus, div.btn:focus { outline: none !important; }` and `.btn { outline: none; }`. Verified via 19 real keyboard `Tab` presses: every tested element showed `outlineStyle: "none"`, `outlineWidth: "0px"`, `boxShadow: "none"` -> `fail` across all 17 sampled focusable elements.
- **WCAG 2.4.13 (Level AAA):** Conditional on a visible focus indicator existing; with zero visible focus indicators on Bad DOM, `2.4.13` is `na` (pre-fix `17` `needs_review` items were redundant duplicates of `2.4.7`).
- **D-04 (WCAG 2.4.4, Level A):** `Click here` (`#assistance-block`), `Read more` (`#services-block`), `Click here` (`#services-block` in info card) — generic link text without `aria-label` -> `needs_review` (3 occurrences).

---

## 4. Occurrence-by-Occurrence Accuracy Matrix (Pre-Fix Report vs Ground Truth)

| WCAG | Pre-Fix Reported Target(s) | Pre-Fix Scanner Result | Actual Ground Truth | Classification | Evidence Reference |
|---|---|---|---|---|---|
| `4.1.2` | `#bad-name-input` | `fail` (A) | Empty accessible name (`labels: 0`, no ARIA) | `CONFIRMED_TRUE_POSITIVE` | `formGroundTruth[0]` |
| `4.1.2` | `#bad-email-input` | `fail` (A) | Empty accessible name (`labels: 0`, no ARIA) | `CONFIRMED_TRUE_POSITIVE` | `formGroundTruth[1]` |
| `4.1.2` | `#bad-program-select` | `fail` (A) | Empty accessible name (`labels: 0`, no ARIA) | `CONFIRMED_TRUE_POSITIVE` | `formGroundTruth[2]` |
| `4.1.2` | `#bad-consent` | `fail` (A) | Empty accessible name (`labels: 0`, no ARIA) | `CONFIRMED_TRUE_POSITIVE` | `formGroundTruth[3]` |
| `1.1.1` | `#fix-hero-img` | `fail` (A) | Informative image, `alt` attribute absent | `CONFIRMED_TRUE_POSITIVE` | `bad-demo-live.html:409` |
| `1.4.3` | `#lang-toggle-btn` | `fail` (`1.00:1`) | `#ffffff` over `rgba(255,255,255,0.08)` + `#0f172a` = `rgb(34,42,59)` → **`14.36:1`** | `CONFIRMED_FALSE_POSITIVE` (Fixed) | `langToggleAlphaCompositingVerification` |
| `1.4.3` | `p.hero-lead` | `fail` | `#94a3b8` on `#f8fafc` (~2.54:1 < 4.5:1) | `CONFIRMED_TRUE_POSITIVE` | `bad-demo-live.html:209` |
| `1.4.3` | `a.btn:nth-of-type(1)` | `fail` | `#ffffff` on `#0d9488` (~3.74:1 < 4.5:1, normal text) | `CONFIRMED_TRUE_POSITIVE` | `bad-demo-live.html:253` |
| `1.4.3` | `a.btn` (ambiguous selector) | `fail` | `#ffffff` on `#0d9488` (~3.74:1); selector matched >1 element pre-fix (Fixed to unique path) | `CONFIRMED_TRUE_POSITIVE` (Selector fixed) | `selectorUniqueness` |
| `1.4.3` | `p:nth-of-type(2)` (footer) | `fail` | `#64748b` on `#0f172a` (~3.75:1 < 4.5:1) | `CONFIRMED_TRUE_POSITIVE` | `bad-demo-live.html:525` |
| `2.4.7` | 17 focusable elements (`a`, `button`, `input`, `select`) | `fail` (wrongly labeled Level `A`) | `outline: none !important` verified via 19 `Tab` presses; **Level AA** | `CONFIRMED_TRUE_POSITIVE` (Level & selectors fixed) | `tabSequence` |
| `2.4.13` | 17 focusable elements | `needs_review` (17 items) | Zero focus indicators exist (`2.4.7` failure); `2.4.13` is conditional/N/A when no indicator exists | `DUPLICATE_OR_INVALID_OCCURRENCE` (17 redundant reviews eliminated; post-fix `na`) | `postFixCounts.wcag2413Status` |
| `2.4.4` | `Click here` (hero), `Read more` (hero), `Click here` (info card) | `needs_review` (3 items) | Generic link text without `aria-label`; context requires human review | `NEEDS_HUMAN_REVIEW` | `wcag244Rule` |

---

## 5–9. Pre-Fix Disposition Totals (47 Reported Actionable Occurrences)
- **True Positives (`CONFIRMED_TRUE_POSITIVE`):** `26` (`4`×4.1.2 + `1`×1.1.1 + `4`×1.4.3 + `17`×2.4.7)
- **False Positives (`CONFIRMED_FALSE_POSITIVE`):** `1` (`#lang-toggle-btn` `1.00:1` alpha-compositing error — **Fixed**)
- **Needs Human Review (`NEEDS_HUMAN_REVIEW`):** `3` (`3`×2.4.4 generic links)
- **Duplicate / Invalid (`DUPLICATE_OR_INVALID_OCCURRENCE`):** `17` (`17`×2.4.13 redundant reviews when zero focus indicator exists — **Fixed**)
- **Non-Verifiable (`NOT_VERIFIABLE_FROM_AVAILABLE_EVIDENCE`):** `0`
- **Post-Fix Bad DOM Actionable Occurrences:** `29` criterion occurrence records across `20` unique physical DOM targets (`43` total records including passing/N/A rule evaluations).

---

## 10–15. Root-Cause Analyses (Levels, Alpha Compositing, Focus, Link Context, Selectors, Pointer UI)

- **10. WCAG Level Correction:** `2.4.7` was `'A'` in `packages/core/src/wcag-metadata.ts:46` and `packages/rules/src/wcag-rules.ts:532`, and `getFindingLevel` trusted `dbLevel` before `getWCAGRuleMeta`. All three were updated to enforce `'AA'`.
- **11. Contrast Alpha Compositing:** `computed-styles-capture.ts` previously stopped at the first non-transparent `backgroundColor` without compositing `alpha < 1`, and `rgbStringToRgb` ignored the 4th alpha channel. Compositing `rgba(255,255,255,0.08)` over `#0f172a` yields `rgb(34,42,59)` and `14.36:1`.
- **12. Focus Testing:** Real `Tab` navigation confirmed `outlineStyle: "none"`, `outlineWidth: "0px"`, `boxShadow: "none"` across 19 tabbed controls. `computed-styles-capture.ts` now also checks `backgroundColor`, `color`, `borderWidth`, `borderStyle`, and `textDecorationLine` changes on focus.
- **13. Link Context:** All 3 generic links (`Click here`, `Read more`, `Click here`) remain `needs_review` with preserved `nearbyText`.
- **14. Selector Uniqueness:** `computed-styles-capture.ts` `getSelector` now emits ancestor-qualified `:nth-of-type` paths; `29/29` actionable occurrences in `occurrence-accuracy-manifest.json` match `1` exact DOM node (`allUniqueSingleMatch: true`).
- **15. Screenshot Pointer Root Cause:** Modal label `<span>` in `ScanDetailPage.tsx:2302` lacked `whitespace-nowrap w-max` inside a narrow percentage-width highlight `div` (e.g. `1%` wide for `#bad-consent`), causing vertical character wrapping, and `-top-6` clipped near `y=0`. Fixed with `whitespace-nowrap w-max`, transparent fill, shrink-to-fit `inline-block` image container, and boundary-aware top/bottom/right-edge placement.

---

## 16. Corrected Annotation Screenshots & Manifest

- `mission-12-4-2-evidence/occurrence-accuracy-manifest.json`
- `mission-12-4-2-evidence/screenshots/modal-bad-consent-412.png`
- `mission-12-4-2-evidence/screenshots/modal-bad-name-input-412.png`
- `mission-12-4-2-evidence/screenshots/modal-fix-hero-img-111.png`
- `mission-12-4-2-evidence/screenshots/modal-hero-lead-143.png`
- `mission-12-4-2-evidence/screenshots/technical-view-counts-clarified.png`

---

## 17–22. Files Changed, Test/Build Verification & Git State

- **Files Changed:**
  - `packages/core/src/wcag-metadata.ts`
  - `packages/rules/src/utils/contrast.ts`
  - `packages/rules/src/wcag-rules.ts`
  - `packages/rules/src/wcag-2-2-rules.ts`
  - `apps/scanner/src/utils/wcag-rule-registry.ts`
  - `apps/scanner/src/crawler/computed-styles-capture.ts`
  - `apps/report-ui/src/pages/ScanDetailPage.tsx`
  - `apps/report-ui/src/pages/FindingsPage.tsx`
  - `apps/report-ui/src/components/UnifiedScanReportView.tsx`
  - `apps/scanner/src/services/__tests__/mission-12-4-2-accuracy-regression.test.ts`
- **Builds:** `@raawi-x/core`, `@raawi-x/rules`, `@raawi-x/scanner`, `@raawi-x/report-ui` — all exited `0`.
- **Tests:**
  - `pnpm --filter @raawi-x/scanner test -- run`: **40 passed (40)** test files, **323 passed (323)** tests.
  - `pnpm test:report-ui:a11y`: **13 passed (18.5s)**.
- **Remaining Limitations:** Contrast evaluation marks elements over `background-image` gradients/images as `isUndetermined` (`needs_review`); pseudo-element (`::before`/`::after`) focus indicators require manual verification when no host element CSS property changes.
- **Git Branch & Commit SHA:** Recorded in final delivery message upon push to `origin/feature/semantic-core`.
