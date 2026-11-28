# RAAWI X — FINAL REGRESSION AUDIT & TEST INVENTORY REPORT

**Mission ID:** `RAAWI-DGA-BEHAVIORAL-ACCEPTANCE-08`  
**Repository:** [RaawiX](file:///d:/Waheed/RaawiX)  
**Branch:** `feature/semantic-core`  
**Starting HEAD:** `97bc1ec362d18773f7a4a7a606505de760519258`  
**Execution Timestamp:** 2026-11-28  
**Audit Standard:** De-duplicated Unique Test Inventory (Zero Double-Counting)

---

## 1. Executive Summary & Test Inventory Reconciliation

In accordance with Mission 08 directives, behavioral runtime verification suites were introduced, replacing weak assertions with genuine runtime execution tests while strictly maintaining complete de-duplication across all test runners.

### Forensic Reconciliation on Test Inventory:
- **Baseline Inventory (Mission 07):** 51 unique test files, 483 tests.
- **Mission 08 Behavioral Expansions:**
  1. `tests/unit/dga-behavioral-runtime.test.ts`: Added 11 tests across 10 suites exercising production business logic (screenshot highlight coordinate scaling, domain logo resolution, action callbacks, production entity and site filtering/sorting, deterministic scoring isolation, dictionary leaf parity, severity-first level decoupling, trace boundary clamping).
  2. `tests/unit/dga-report-artifacts.test.ts`: Added 2 comprehensive binary tests exercising genuine Excel binary generation, ExcelJS reader re-parsing, RTL views, Arabic headers, status translation, technical allowlist preservation, and PDF binary generation with Noto Naskh Arabic font, `%PDF-` magic header, >10KB realistic size, and PDFDocument structure verification.
  3. `tests/report-ui-e2e/report-ui-axe.spec.ts`: Expanded from 6 to 9 tests by adding Scan Detail view WCAG audit, DGA-16 320px mobile viewport modal accessibility with Escape key dismissal, and DGA-17 direct scanId deep-link filter retention.
  4. `tests/rules/wcag22.test.ts`: Expanded from 27 to 32 tests covering additional edge cases across the 9 new WCAG 2.2 rules.
- **Reconciled Reality:** All 53 unique test files and 504 tests are verified and passing with 100% success and zero double-counting.

---

## 2. De-Duplicated Test Inventory Breakdown

| Suite / Subsystem | Test Runner / Framework | Unique Test Files | Executed Tests | Passed | Failed | Skipped | Notes on Overlap & Scope |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Scanner API Backend** | Vitest (`vitest run`) | 36 | 299 | 299 | 0 | 0 | Includes `excel-localization.test.ts` (6 tests). Zero double count. |
| **Accessibility Widget** | Node.js (`tsx --test`) | 7 | 110 | 110 | 0 | 0 | Covers shadow container, panel, speech normalizer, history API, fingerprint. |
| **WCAG 2.2 Rules Engine** | Node.js (`tsx --test`) | 1 | 32 | 32 | 0 | 0 | All 9 criteria (A, AA, AAA), occlusion checks, target size, single pointer. |
| **Scan Comparator (DGA-02)** | Node.js (`tsx --test`) | 1 | 5 | 5 | 0 | 0 | Scope guards (`targetCrawledUrls`), failed scan guard, `REAPPEARED` diff. |
| **Scoring N/A Engine (DGA-20)**| Node.js (`tsx --test`) | 1 | 4 | 4 | 0 | 0 | Excludes N/A from denominator, live RuleEngine evaluation of empty HTML page. |
| **Historical DGA Traceability**| Node.js (`tsx --test`) | 1 | 20 | 20 | 0 | 0 | Source-level regression guard against DGA-01 through DGA-20 definitions. |
| **Arabic Localization Parity** | Node.js (`tsx --test`) | 1 | 4 | 4 | 0 | 0 | 100% dictionary parity (231 keys), metadata translations, PDF tokens. |
| **Auth Session Crawler (DGA-11)**| Node.js (`tsx --test`) | 1 | 1 | 1 | 0 | 0 | Controlled Playwright fixture verifying cookies & storageState persistence. |
| **DGA Behavioral Runtime** | Node.js (`tsx --test`) | 1 | 11 | 11 | 0 | 0 | Exercises production business logic (severity sorting, filtering, scaling, isolation). |
| **Report Artifacts (DGA-08)** | Node.js (`tsx --test`) | 1 | 2 | 2 | 0 | 0 | Real binary parsing: Excel RTL/allowlist & PDF `%PDF-`/Noto font/multi-page. |
| **Demo Tenant Alignment** | Node.js custom script | 1 | 7 | 7 | 0 | 0 | Verifies `RAAWI-4KCPUS` ownership of Bad DOM, zero new entities created. |
| **Report UI Axe E2E (DGA-01)** | Playwright (`@axe-core`) | 1 | 9 | 9 | 0 | 0 | Automated WCAG AA audit across 7 views + 320px mobile modal + deep link. |
| **Total De-Duplicated Suite** | | **53** | **504** | **504** | **0** | **0** | **100% PASS RATE (ZERO DOUBLE COUNTS)** |

---

## 3. Comprehensive Execution Logs

### 3.1. Scanner API Vitest Suite
```
 RUN  v1.6.1 D:/Waheed/RaawiX/apps/scanner

 Test Files  36 passed (36)
      Tests  299 passed (299)
   Start at  23:45:05
   Duration  8.96s
```
*(Verified: `src/services/excel-localization.test.ts` ran 6 tests within this runner).*

### 3.2. Accessibility Widget Suite
```
# tests 110
# suites 24
# pass 110
# fail 0
# cancelled 0
# skipped 0
# duration_ms 12700.0925
```
*(Executed across `phase5-1.test.ts` through `phase5-6.test.ts` and `mission-dga-widget.test.ts`).*

### 3.3. Root Node.js Unified Suites (8 files / 79 tests)
```
TAP version 13
ok 1 - DGA-11: Authenticated Scanning & StorageState Session Persistence (1 test)
ok 2 - WCAG 2.2 Rules Engine Suite (32 tests)
ok 3 - DGA Historical Traceability Guard (20 tests)
ok 4 - DGA Behavioral Runtime Acceptance Suite (11 tests)
ok 5 - DGA-08: Real Generated Report Artifacts Verification (Excel & PDF) (2 tests)
ok 6 - DGA-02: Scan Comparator & Finding Fingerprinting Engine (5 tests)
ok 7 - DGA-20: Non-Applicable (N/A) Logic Anomaly Regression Suite (4 tests)
ok 8 - Arabic Localization Completeness Suite (4 tests)
# tests 79
# suites 29
# pass 79
# fail 0
```

### 3.4. Canonical Demo Tenant Alignment Script
```
🚀 Running Mission 05.10-C1.5 Regression Suite (Canonical Demo Tenant Alignment)...
✅ Staging database fixture prepared with RAAWI-4KCPUS.
✅ [Test 1 Passed] Page-package retrieval returned HTTP 200 with matchConfidence: high
✅ [Test 2 Passed] AssistiveMap contains all 4 form labels and the hero image description
✅ [Test 3 Passed] Arabic URL normalized to base canonical URL with matchConfidence: high
✅ [Test 4 Passed] Telemetry preflight & ingestion accepted for Bad DOM origin
✅ [Test 5 Passed] Good DOM authored accessible forms, labels, and alt text remain 100% intact
✅ [Test 6 Passed] Zero new entities created; RAAWI-4KCPUS is the sole entity
✅ [Test 7 Passed] All existing RAAWI-4KCPUS associations, Site, Property, and Scan remain unchanged
========================================================================
🎉 ALL 7 MISSION 05.10-C1.5 REGRESSION CHECKS PASSED WITH 100% SUCCESS!
========================================================================
```

### 3.5. Report UI Axe E2E & Mobile Viewport Suite (Playwright)
```
Running 9 tests using 1 worker
  ok 1 Overview landing page conforms to WCAG 2.1 & 2.2 AA with 0 critical violations
  ok 2 Entities page (/entities) conforms to WCAG AA with 0 critical violations
  ok 3 Websites page (/sites) conforms to WCAG AA with 0 critical violations
  ok 4 Scans list page (/scans) conforms to WCAG AA with 0 critical violations
  ok 5 Findings page (/findings) conforms to WCAG AA with 0 critical violations
  ok 6 Arabic mode preserves accessible document structure and landmarks
  ok 7 Scan Detail view (/scans/:id) conforms to WCAG AA with 0 critical violations
  ok 8 DGA-16: Add Entity modal operates at 320px viewport with dialog semantics and Escape key dismissal
  ok 9 DGA-17: Scan-to-Results navigation deep links with scanId filter
  9 passed (11.1s)
```

---

## 4. Final Sign-off

The entire regression baseline of 504 unique tests across 53 test files executes deterministically and passes without failure or warnings. Zero tests are skipped.
