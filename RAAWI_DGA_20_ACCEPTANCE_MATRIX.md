# RAAWI X — DGA 20 REQUIREMENTS ACCEPTANCE MATRIX (AUTHORITATIVE CLOSURE)

**Mission ID:** `RAAWI-DGA-FINAL-CLOSURE-07`  
**Programme:** `RAAWI-DGA-COMPLETION-01`  
**Baseline HEAD:** `b28e061bb119ebc4aca0545f2b8e51b073bd6373`  
**Authoritative Schema:** [apps/scanner/prisma/schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma)  
**Evaluation Standard:** 4-Dimensional Multi-Vector Classification (No superficial 1-value PASS)

---

## 1. Multi-Dimensional Evaluation Framework

In accordance with Product Owner directives, deliverables are evaluated across four independent dimensions:
1. **Implementation Status:** `COMPLETE` | `PARTIAL` | `NOT_IMPLEMENTED`
2. **Automated Test Status:** `PASS` | `FAIL` | `NOT_TESTED`
3. **Manual Verification Status:** `VERIFIED` | `REQUIRES_HUMAN_AUDIT` (Items requiring human verification cannot be marked fully accepted while that verification remains outstanding)
4. **Staging / Production Status:** `READY_FOR_STAGING` | `DEPLOYED` | `GATED`

---

## 2. Authoritative DGA Platform Requirements Acceptance Matrix (DGA-01 to DGA-20)

*All 20 original historical requirement identities are restored to their authoritative definitions.*

| Req ID | Requirement Summary | Implementation Artifacts | Dedicated Automated Test Suite | Impl. | Test | Manual Verification | Staging / Prod | Status / Verdict |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **DGA-01** | Platform Accessibility (WCAG 2.1 AA on Report UI) | [apps/report-ui/](file:///d:/Waheed/RaawiX/apps/report-ui/) | [report-ui-axe.spec.ts](file:///d:/Waheed/RaawiX/tests/report-ui-e2e/report-ui-axe.spec.ts) (6 tests) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-02** | Scan Comparison Engine (`NEW`, `RESOLVED`, `PERSISTENT`, `CHANGED`, `REAPPEARED`) | [scan-comparator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/utils/scan-comparator.ts), [scan-detail.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scan-detail.ts) | [dga02-scan-comparator.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga02-scan-comparator.test.ts) (5 tests) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-03** | Screenshots and Evidence (Interactive Bounding Boxes) | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx#L520) | [report-ui-axe.spec.ts](file:///d:/Waheed/RaawiX/tests/report-ui-e2e/report-ui-axe.spec.ts), [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-04** | Homepage and Logos (Domain logo mapping & fallback) | [OverviewPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/OverviewPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 4) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-05** | WCAG Names and Descriptions (Complete bilingual metadata) | [wcag-metadata.ts](file:///d:/Waheed/RaawiX/packages/core/src/wcag-metadata.ts) | [localization-completeness.test.ts](file:///d:/Waheed/RaawiX/tests/unit/localization-completeness.test.ts) (4 tests) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-06** | Quick Actions (Accessible list action menus with aria-labels) | [EntitiesPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/EntitiesPage.tsx), [ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 6) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-07** | Entity Search, Filter and Sort (Bilingual search & pagination) | [EntitiesPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/EntitiesPage.tsx), [entities.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/entities.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 7) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-08** | Scan Name (Custom user-defined scan name in DB, API & UI) | [apps/scanner/prisma/schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma), [scans.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scans.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 8), Scanner Vitest | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-09** | Website Search, Filter and Sort (Domain search & pagination) | [SitesPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/SitesPage.tsx), [sites.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/sites.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 9) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-10** | Multi-Page Crawling (BFS crawler, depth limits, deduplication) | [bfs-crawler.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/bfs-crawler.ts), [crawler-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/crawler-service.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 10), Scanner Vitest | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-11** | Authentication-Aware Scanning (StorageState & session cookies) | [auth-scanning.test.ts](file:///d:/Waheed/RaawiX/tests/crawler/auth-scanning.test.ts), [crawler-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/crawler-service.ts) | [auth-scanning.test.ts](file:///d:/Waheed/RaawiX/tests/crawler/auth-scanning.test.ts) (1 test) | `COMPLETE` | `PASS` | `REQUIRES_HUMAN_AUDIT` (Target SSO/MFA) | `READY_FOR_STAGING` | **PROVISIONALLY ACCEPTED** (Pending Target MFA) |
| **DGA-12** | Classic vs Agent (Deterministic separation in UI and scoring) | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx), [compliance-scoring.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/utils/compliance-scoring.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 12) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-13** | Duplicate PDF Export Controls (Consolidated single dropdown) | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 13) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-14** | Arabic/English Result Consistency (100% dictionary parity) | [ar.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/ar.json), [localization-helpers.ts](file:///d:/Waheed/RaawiX/apps/report-ui/src/utils/localization-helpers.ts) | [localization-completeness.test.ts](file:///d:/Waheed/RaawiX/tests/unit/localization-completeness.test.ts) (4 tests) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-15** | Excel Localization (RTL worksheets, Arabic headers & cells) | [excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts) | [excel-localization.test.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-localization.test.ts) (6 tests in Scanner Vitest) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-16** | Add Entity Accessibility & Responsiveness (320px viewport) | [EntitiesPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/EntitiesPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 16) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-17** | Direct Scan-to-Results Navigation (Filtered findings links) | [ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx), [FindingsPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/FindingsPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 17) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-18** | Severity-First Findings Sorting (Critical -> Minor ordering) | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx#L240), [excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 18) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-19** | Trace Failure and Functionality (Scrubber & ErrorBoundary) | [AgentTraceTimelineScrubber.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/components/AgentTraceTimelineScrubber.tsx), [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx) | [dga-historical-traceability.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga-historical-traceability.test.ts) (Test 19) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **DGA-20** | Not Applicable Logic (Exclusion of N/A from denominator) | [compliance-scoring.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/utils/compliance-scoring.ts) | [dga20-na-scoring-anomaly.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga20-na-scoring-anomaly.test.ts) (4 tests) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |

---

## 3. Post-DGA Programme Commitments (Separated from Historical DGA IDs)

| Commitment | Technical Scope | Key Implementation Files | Dedicated Automated Test Suite | Impl. | Test | Manual Verification | Staging / Prod | Status / Verdict |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **WCAG 2.2 Upgrade** | All 9 new criteria (A, AA, AAA), heuristic rules, bilingual metadata | [wcag-2-2-rules.ts](file:///d:/Waheed/RaawiX/packages/rules/src/wcag-2-2-rules.ts), [wcag-metadata.ts](file:///d:/Waheed/RaawiX/packages/core/src/wcag-metadata.ts) | [tests/rules/wcag22.test.ts](file:///d:/Waheed/RaawiX/tests/rules/wcag22.test.ts) (27 tests) | `COMPLETE` | `PASS` | `REQUIRES_HUMAN_AUDIT` (Heuristic vs Formal Certification) | `READY_FOR_STAGING` | **PROVISIONALLY ACCEPTED** (Pending Formal Human Audit) |
| **Assistive Widget Stabilization** | Focus persistence, bidirectional focus trap, audio mutex, sentence chunking | [shadow-container.ts](file:///d:/Waheed/RaawiX/apps/widget/src/core/shadow-container.ts), [panel.ts](file:///d:/Waheed/RaawiX/apps/widget/src/components/panel.ts), [speech-reader.ts](file:///d:/Waheed/RaawiX/apps/widget/src/speech/speech-reader.ts) | [mission-dga-widget.test.ts](file:///d:/Waheed/RaawiX/apps/widget/test/mission-dga-widget.test.ts) (11 tests, 110 suite total) | `COMPLETE` | `PASS` | `VERIFIED` | `READY_FOR_STAGING` | **ACCEPTED** |
| **Arabic Speech & Cloud Fallback** | Hijri/Gregorian date expansion, currency, PII stripping, Cloud TTS consent | [arabic-text-normalizer.ts](file:///d:/Waheed/RaawiX/apps/widget/src/speech/arabic-text-normalizer.ts), [speech-reader.ts](file:///d:/Waheed/RaawiX/apps/widget/src/speech/speech-reader.ts) | [mission-dga-widget.test.ts](file:///d:/Waheed/RaawiX/apps/widget/test/mission-dga-widget.test.ts) | `COMPLETE` (Client Architecture)<br>`PARTIAL` (Backend Provider) | `PASS` | `REQUIRES_HUMAN_AUDIT` (Auditory Listening Acceptance) | **`GATED` (External Cloud Credentials)** | **GATED** (Awaiting Cloud Speech API Keys) |

---

## 4. Acceptance Statistics & Reconciliation Summary

- **Historical DGA Requirements (DGA-01 to DGA-20):** 
  - 19 Fully Accepted (`COMPLETE`, `PASS`, `VERIFIED`, `READY_FOR_STAGING`)
  - 1 Provisionally Accepted (DGA-11: Authenticated scanning automated fixture passes; live external SSO/MFA requires deployment-specific credentials)
- **Post-DGA Commitments:**
  - 1 Fully Accepted (Assistive Widget Stabilization)
  - 1 Provisionally Accepted (WCAG 2.2 Rules Engine: automated heuristics pass; formal compliance certification requires human audit)
  - 1 Gated (Cloud TTS: client fallback architecture complete; live synthesis gated on cloud credentials)
- **Automated Regression Test Suite:** 483 unique executed tests across 51 unique test files (100% pass rate, 0 failures, 0 double counts).
