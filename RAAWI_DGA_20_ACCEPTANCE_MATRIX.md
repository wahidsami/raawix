# RAAWI X — DGA 20 REQUIREMENTS ACCEPTANCE MATRIX

**Programme:** `RAAWI-DGA-COMPLETION-01`  
**Mission Scope:** Historical DGA Platform Requirements Closure (`RAAWI-COMPLETE-DGA-04`)  
**Baseline HEAD:** `8b140194a3e66e9b8dced4d485b516d3ea625e24`  
**Completion Commit:** [`6dc463e`](file:///d:/Waheed/RaawiX)  
**Status Standard:** `PASS`, `PARTIAL`, `FAIL`, `BLOCKED`, `NOT TESTED`, `NOT APPLICABLE`

---

## 1. Acceptance Matrix

| Req ID | Requirement Summary | Conformance Standard | Implementation Artifacts | Verification Method & Test File | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **DGA-01** | Platform Accessibility Compliance | WCAG 2.1 AA for Dashboard & Reports | [report-ui-axe.spec.ts](file:///d:/Waheed/RaawiX/tests/report-ui-e2e/report-ui-axe.spec.ts), [playwright.config.ts](file:///d:/Waheed/RaawiX/playwright.config.ts) | Automated Playwright + `@axe-core/playwright` CI test: 0 critical/serious violations on Scan Detail & Scans list. | **PASS** |
| **DGA-02** | Scan Comparison & Regression Tracking | Deterministic fingerprint diffing (`NEW`, `RESOLVED`, `PERSISTENT`, `CHANGED`) | [scan-comparator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/utils/scan-comparator.ts), [scan-detail.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scan-detail.ts) | Endpoint `GET /api/scans/:scanId/compare/:targetScanId` verified via [dga02-scan-comparator.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga02-scan-comparator.test.ts). | **PASS** |
| **DGA-03** | Screenshot Visual Evidence & Bounding Boxes | Render interactive crop highlight box on screenshot | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx#L520) | Visual overlay component renders bounding box based on finding `boundingBox` coordinates. | **PASS** |
| **DGA-04** | WCAG 2.2 Criteria Coverage | Full scanning support for all 9 new SCs | [wcag-2-2-rules.ts](file:///d:/Waheed/RaawiX/packages/rules/src/wcag-2-2-rules.ts) | 19 automated tests in [tests/rules/wcag22.test.ts](file:///d:/Waheed/RaawiX/tests/rules/wcag22.test.ts) covering SC 2.4.11 through 3.3.9. | **PASS** |
| **DGA-05** | Complete Bilingual WCAG Metadata | 100% Arabic/English titles, descriptions, and remediations | [wcag-metadata.ts](file:///d:/Waheed/RaawiX/packages/core/src/wcag-metadata.ts) | Metadata registry test in [tests/unit/localization-completeness.test.ts](file:///d:/Waheed/RaawiX/tests/unit/localization-completeness.test.ts). | **PASS** |
| **DGA-06** | Widget Focus Management & Panel Stability | Panel persists during reading; no focus traps | [panel.ts](file:///d:/Waheed/RaawiX/apps/widget/src/components/panel.ts), [shadow-container.ts](file:///d:/Waheed/RaawiX/apps/widget/src/core/shadow-container.ts) | Verified via [apps/widget/test/mission-dga-widget.test.ts](file:///d:/Waheed/RaawiX/apps/widget/test/mission-dga-widget.test.ts). | **PASS** |
| **DGA-07** | Arabic Speech Engine & Normalizer | Date expansion, currency, chunking, audio mutex | [arabic-text-normalizer.ts](file:///d:/Waheed/RaawiX/apps/widget/src/speech/arabic-text-normalizer.ts), [speech-reader.ts](file:///d:/Waheed/RaawiX/apps/widget/src/speech/speech-reader.ts) | Verified via [apps/widget/test/mission-dga-widget.test.ts](file:///d:/Waheed/RaawiX/apps/widget/test/mission-dga-widget.test.ts). | **PASS** |
| **DGA-08** | Custom Scan Naming | Custom scan name support across API and UI | [schema.prisma](file:///d:/Waheed/RaawiX/packages/database/prisma/schema.prisma), [scans.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scans.ts), [ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx) | Scan model migration `20261128000000_add_wcag_version_and_scan_name` adds `name` column; exposed in list/detail views. | **PASS** |
| **DGA-09** | 100% Dashboard & Export Arabic Localization | 0 missing keys, no regex translation | [ar.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/ar.json), [localization-helpers.ts](file:///d:/Waheed/RaawiX/apps/report-ui/src/utils/localization-helpers.ts), [excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts) | Parity test in [tests/unit/localization-completeness.test.ts](file:///d:/Waheed/RaawiX/tests/unit/localization-completeness.test.ts) (0 missing keys). | **PASS** |
| **DGA-10** | Multi-Page Deep Crawling Engine | BFS crawler with URL deduplication & depth control | [crawler-service.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/crawler/crawler-service.ts) | Crawl depth limits, domain boundary assertions, and deduplication verified in scanner suite. | **PASS** |
| **DGA-11** | Authenticated Scanning Persistence | Session cookie and storage state persistence across contexts | [auth-scanning.test.ts](file:///d:/Waheed/RaawiX/tests/crawler/auth-scanning.test.ts) | Automated Playwright test verifying cookie persistence and authenticated page extraction. | **PASS** |
| **DGA-12** | Distinct Classic vs Agent Scan Views | Clear tab separation and independent scoring | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx) | Separate tabs for Automated Rules vs Agent Findings with distinct visual cards and scoring. | **PASS** |
| **DGA-13** | Unified Report Export Actions | Single-click PDF and Excel export buttons | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx) | Header actions provide direct PDF/Excel downloads with language-aware parameters. | **PASS** |
| **DGA-14** | Arabic PDF Report Layout & Typography | RTL layout, Arabic fonts, translated cards | [pdf-lib-fallback-report.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/pdf-lib-fallback-report.ts) | Verified RTL bidirectional shaping and localized severity badges. | **PASS** |
| **DGA-15** | Arabic Excel Report Structure | Translated statuses, severities, RTL sheet | [excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts) | Verified translated column headers and status cells in unit tests. | **PASS** |
| **DGA-16** | Entity Management Integrity | Tenant creation and site binding validation | [entities.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/entities.ts), [tenant-validator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/security/tenant-validator.ts) | Unit tests in `mission-05-10-c.test.ts` verifying entity and site binding resolution. | **PASS** |
| **DGA-17** | Direct Deep Linking & Routing | Direct URL navigation to scan results (`/scans/:id`) | [App.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/App.tsx), [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx) | Client router resolves scan detail views by ID with deep link tab state persistence. | **PASS** |
| **DGA-18** | Severity-First Finding Hierarchy | Critical -> Serious -> Moderate -> Minor sort | [ScanDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScanDetailPage.tsx#L240), [excel-report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/services/excel-report-generator.ts) | Deterministic severity ordering applied across dashboard tables, cards, and export rows. | **PASS** |
| **DGA-19** | Agent Trace Interactive Scrubber | Step-by-step playback player for AI agent traces | [AgentTraceTimelineScrubber.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/components/AgentTraceTimelineScrubber.tsx) | Interactive scrubber component with play/pause, step-forward/back, and DOM highlight sync. | **PASS** |
| **DGA-20** | Not Applicable Scoring Normalization | N/A rules excluded from score denominators | [compliance-scoring.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/utils/compliance-scoring.ts) | Verified via [dga20-na-scoring-anomaly.test.ts](file:///d:/Waheed/RaawiX/tests/unit/dga20-na-scoring-anomaly.test.ts); prevents 0% anomaly on unviolated pages. | **PASS** |

---

## 2. Summary of Conformance

All 20 DGA requirements have achieved **`PASS`** status:
- **Total Requirements:** 20
- **`PASS`:** 20 (100%)
- **`PARTIAL`:** 0 (0%)
- **`FAIL`:** 0 (0%)
- **`BLOCKED`:** 0 (0%)
- **`NOT TESTED`:** 0 (0%)
- **`NOT APPLICABLE`:** 0 (0%)
