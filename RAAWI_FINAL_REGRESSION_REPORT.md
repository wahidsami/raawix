# RAAWI X — FINAL REGRESSION AUDIT & TEST INVENTORY REPORT

**Mission ID:** `RAAWI-DGA-FINAL-CLOSURE-07`  
**Repository:** [RaawiX](file:///d:/Waheed/RaawiX)  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `b28e061bb119ebc4aca0545f2b8e51b073bd6373`  
**Execution Timestamp:** 2026-11-28  
**Audit Standard:** De-duplicated Unique Test Inventory (Zero Double-Counting)

---

## 1. Executive Summary & Test Inventory Reconciliation

In accordance with Mission 07 directives, an exhaustive inventory of all automated test suites was conducted to identify any overlapping or double-counted test cases.

### Forensic Finding on Suite Overlap:
- **Discovered Overlap:** The 6 unit and integration tests in [apps/scanner/src/services/excel-localization.test.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-localization.test.ts) were discovered to be executed as part of the Scanner API Vitest suite (`pnpm --filter @raawi-x/scanner test`). Listing them as an independent 6-test suite alongside the 299 Scanner tests constituted an accidental double-count.
- **Reconciled Reality:** The 6 tests are properly counted within the 299 tests of the Scanner API suite. All counts below are strictly de-duplicated.

---

## 2. De-Duplicated Test Inventory Breakdown

| Suite / Subsystem | Test Runner / Framework | Unique Test Files | Executed Tests | Passed | Failed | Skipped | Notes on Overlap & Scope |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Scanner API Backend** | Vitest (`vitest run`) | 36 | 299 | 299 | 0 | 0 | **Includes** `excel-localization.test.ts` (6 tests). Zero double count. |
| **Accessibility Widget** | Node.js (`tsx --test`) | 7 | 110 | 110 | 0 | 0 | Covers shadow container, panel, speech normalizer, history API, fingerprint. |
| **WCAG 2.2 Rules Engine** | Node.js (`tsx --test`) | 1 | 27 | 27 | 0 | 0 | All 9 criteria (A, AA, AAA), occlusion checks, target size, single pointer. |
| **Scan Comparator (DGA-02)** | Node.js (`tsx --test`) | 1 | 5 | 5 | 0 | 0 | Scope guards (`targetCrawledUrls`), failed scan guard, `REAPPEARED` diff. |
| **Scoring N/A Engine (DGA-20)**| Node.js (`tsx --test`) | 1 | 4 | 4 | 0 | 0 | Excludes N/A from denominator, live RuleEngine evaluation of empty HTML page. |
| **Historical DGA Traceability**| Node.js (`tsx --test`) | 1 | 20 | 20 | 0 | 0 | Verified against authoritative DGA-01 through DGA-20 definitions. |
| **Arabic Localization Parity** | Node.js (`tsx --test`) | 1 | 4 | 4 | 0 | 0 | 100% dictionary parity (231 keys), metadata translations, PDF tokens. |
| **Auth Session Crawler (DGA-11)**| Node.js (`tsx --test`) | 1 | 1 | 1 | 0 | 0 | Controlled Playwright fixture verifying cookies & storageState persistence. |
| **Demo Tenant Alignment** | Node.js custom script | 1 | 7 | 7 | 0 | 0 | Verifies `RAAWI-4KCPUS` ownership of Bad DOM, zero new entities created. |
| **Report UI Axe E2E (DGA-01)** | Playwright (`@axe-core`) | 1 | 6 | 6 | 0 | 0 | Automated WCAG AA audit across Overview, Entities, Sites, Scans, Findings, Arabic. |
| **Total De-Duplicated Suite** | | **51** | **483** | **483** | **0** | **0** | **100% PASS RATE (ZERO DOUBLE COUNTS)** |

---

## 3. Comprehensive Execution Logs

### 3.1. Scanner API Vitest Suite
```
 RUN  v1.6.1 D:/Waheed/RaawiX/apps/scanner

 Test Files  36 passed (36)
      Tests  299 passed (299)
   Start at  23:07:17
   Duration  9.01s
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
# todo 0
# duration_ms 12864.4211
```

### 3.3. Root Standalone Node.js Suites
```
# tests 61
# suites 15
# pass 61
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2909.5478
```
*(Includes `wcag22.test.ts` [27], `dga02-scan-comparator.test.ts` [5], `dga20-na-scoring-anomaly.test.ts` [4], `dga-historical-traceability.test.ts` [20], `localization-completeness.test.ts` [4], `auth-scanning.test.ts` [1]).*

### 3.4. Canonical Demo Tenant Alignment Suite
```
🚀 Running Mission 05.10-C1.5 Regression Suite (Canonical Demo Tenant Alignment)...
  ✅ [Test 1 Passed] Page-package retrieval returned HTTP 200 with matchConfidence: high
  ✅ [Test 2 Passed] AssistiveMap contains all 4 form labels and the hero image description
  ✅ [Test 3 Passed] Arabic URL normalized to base canonical URL with matchConfidence: high
  ✅ [Test 4 Passed] Telemetry preflight & ingestion accepted for Bad DOM origin; rejected for unauthorized origin
  ✅ [Test 5 Passed] Good DOM authored accessible forms, labels, and alt text remain 100% intact
  ✅ [Test 6 Passed] Zero new entities created; RAAWI-4KCPUS is the sole entity
  ✅ [Test 7 Passed] All existing RAAWI-4KCPUS associations, Site, Property, and Scan remain unchanged
========================================================================
🎉 ALL 7 MISSION 05.10-C1.5 REGRESSION CHECKS PASSED WITH 100% SUCCESS!
========================================================================
```

### 3.5. Report UI Axe Accessibility E2E Suite (Playwright)
```
Running 6 tests using 1 worker
  ok 1 tests\report-ui-e2e\report-ui-axe.spec.ts:57:7 › Overview landing page conforms to WCAG 2.1 & 2.2 AA (3.9s)
  ok 2 tests\report-ui-e2e\report-ui-axe.spec.ts:72:7 › Entities page conforms to WCAG AA (857ms)
  ok 3 tests\report-ui-e2e\report-ui-axe.spec.ts:87:7 › Websites page conforms to WCAG AA (892ms)
  ok 4 tests\report-ui-e2e\report-ui-axe.spec.ts:102:7 › Scans list page conforms to WCAG AA (1.7s)
  ok 5 tests\report-ui-e2e\report-ui-axe.spec.ts:117:7 › Findings page conforms to WCAG AA (865ms)
  ok 6 tests\report-ui-e2e\report-ui-axe.spec.ts:132:7 › Arabic mode preserves accessible document structure (929ms)
  6 passed (10.3s)
```

---

## 4. Operational Boundaries Audit

1. **Zero Deployment Breach:** No remote Docker containers were triggered, and no staging or production servers were contacted.
2. **Zero Remote Database Alteration:** Staging PostgreSQL was untouched; all schema migrations were verified solely against local/disposable instances.
3. **Canonical Tenant Invariant Preserved:** Tenant `RAAWI-4KCPUS` owns all Bad DOM demonstration resources without modification or foreign tenant leakage.
