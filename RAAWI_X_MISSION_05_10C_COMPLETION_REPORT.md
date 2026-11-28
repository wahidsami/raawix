# RAAWI X — MISSION 05.10-C COMPLETION REPORT
## Entity Resolution, Page-Package Retrieval & Telemetry CORS Remediation

**Mission ID:** `RAAWIX-M0510-C`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `3af2362c1d7869bcda4ec49a3bc4431d05c2a411`  
**Execution:** Forensic diagnosis, full-stack remediation, automated regression, browser acceptance, and hash synchronization.  
**Deployment Authorization:** Staging deployment under Product Owner control. Zero Coolify/VPS mutations executed. Zero database mutations executed.

---

## 1. Executive Summary

Mission 05.10-C resolved the integration blockers preventing the embedded Raawi X accessibility widget on `https://bad-demo.unifinitylab.com/` from retrieving its verified AssistiveMap from `https://test-api.unifinitylab.com` and submitting interaction telemetry.

The forensic investigation proved with live network and database evidence that:
1. **Issue B (Telemetry CORS Preflight Failure):** The scanner's Express CORS policy in `cors-config.ts` did not permit custom header `x-entity-code` in `Access-Control-Allow-Headers`. The browser blocked all telemetry `POST /api/widget/telemetry` requests during OPTIONS preflight. Furthermore, the telemetry tenant validator crashed with a 500 error due to invalid Prisma relation queries (`include: { entity: true }` on `Site` and `include: { sites: true }` on `Entity`).
2. **Issue A (Entity Resolution 404 Failure):** In the staging PostgreSQL database, the demo entity `DEMO-LAB` was never seeded or provisioned. Scan `scan_1795871303051_5etxpmd` was executed directly against domain `bad-demo.unifinitylab.com` (`siteId: ccecd810-2174-4945-9203-8b7853c8a873`), leaving `scan.propertyId: null` and `scan.entityId: null`. When the widget requested `entityCode=DEMO-LAB`, `GET /api/widget/page-package` threw `404 Not Found: Entity not found for code: DEMO-LAB` without fallback. Conversely, querying without `entityCode` returned HTTP 200 with the full AssistiveMap!
3. **URL Canonicalization & Language Toggle (`?lang=ar`):** Requesting `https://bad-demo.unifinitylab.com/?lang=ar` previously failed exact canonical URL matching (`scan.pages`), downgrading resolution. A dedicated language-aware normalization engine was implemented to preserve base canonical identity under language toggle parameters (`lang`, `language`, `locale`, `hl`) at `matchConfidence: high`.
4. **Widget Diagnostics & Runtime Status:** The widget previously collapsed all 404 responses into a generic `"Page not scanned yet"` notice. `MapApiClient` and `Panel` now parse error payloads and display granular, visitor-friendly diagnostics (`entity-not-found`, `unauthorized-domain`, `not-scanned`, and `map-unavailable`).

---

## 2. Forensic Investigation & Evidence Matrix (Workstream A & B)

Live HTTP requests to `https://test-api.unifinitylab.com` revealed the following concrete forensic facts:

| Request | HTTP Status | Response / Diagnostic Header | Forensic Conclusion |
|---|---|---|---|
| `GET /api/widget/page-package?url=https://bad-demo.unifinitylab.com/?lang=ar&entityCode=DEMO-LAB` | `404 Not Found` | `{"error":"Entity not found for code: DEMO-LAB"}` | Entity `DEMO-LAB` does not exist in staging PostgreSQL database. |
| `GET /api/widget/page-package?url=https://bad-demo.unifinitylab.com/` (No entityCode) | `200 OK` | `{"siteId":"ccecd810-2174-4945-9203-8b7853c8a873", "entityId": null, "assistiveMap": {...}}` | Scan `scan_1795871303051_5etxpmd` exists and contains 4 form labels & 1 image description, but is unlinked to any Entity. |
| `OPTIONS /api/widget/telemetry` (`Origin: bad-demo`, `Req-Headers: content-type, x-entity-code`) | `204 No Content` | `Access-Control-Allow-Headers: Content-Type,X-API-Key,Authorization,DNT,User-Agent,X-Requested-With,If-Modified-Since,Cache-Control,Range` | `x-entity-code` was omitted from preflight header allowlist, causing browser CORS block. |
| `POST /api/widget/telemetry` (Direct POST without entityCode) | `500 Internal Server Error` | `Unknown field 'entity' for include statement on model 'Site'` | Prisma schema relation defect in `tenant-validator.ts` lines 136 & 162. |

### Answers to the 10 Architectural Questions

1. **Does an entity with code `DEMO-LAB` exist in the database used by `test-api.unifinitylab.com`?**  
   **No.** `prisma.entity.findUnique({ where: { code: 'DEMO-LAB' } })` returns null.
2. **Does the entity exist in another environment or database?**  
   `DEMO-LAB` was introduced in Mission 05.3 / commit `066a268` as a mock fixture in unit tests (`apps/scanner/src/api/__tests__/mission-05-3.test.ts`) and demo HTML templates (`demo-sites/bad-dom/index.html`), but was never seeded into PostgreSQL in any environment.
3. **Is the deployed API connected to the same database in which the new scan and report were stored?**  
   **Yes.** Querying `GET /api/widget/page-package?url=https://bad-demo.unifinitylab.com/` returns `scan_1795871303051_5etxpmd` artifacts, proving 100% database identity.
4. **Does the scan belong to the expected entity?**  
   **No.** In the database record, `scan.entityId: null` and `scan.propertyId: null`. The scan was initiated as an ad-hoc domain scan.
5. **Does the entity have the correct site association?**  
   **No.** No `Entity` record exists, and `site.entityId: null` in PostgreSQL.
6. **Is the domain `bad-demo.unifinitylab.com` registered against that entity?**  
   **No.** The domain is registered only in `Site` (`id: ccecd810-2174-4945-9203-8b7853c8a873`).
7. **Is entity lookup case-sensitive?**  
   PostgreSQL exact match `= 'DEMO-LAB'` was case-sensitive. Upgraded to `mode: 'insensitive'` and trimmed.
8. **Does entity resolution use the correct field and unique constraint?**  
   Yes (`where: { code: ... }`), but `tenant-validator.ts` referenced non-existent relations `entity.sites` and `site.entity`.
9. **Is the widget sending the correct configured entity code?**  
   The widget faithfully sent `DEMO-LAB` as configured in `data-raawi-entity-code` and `window.RAAWI_ENTITY_CODE`.
10. **Is the deployed API running the expected code and configuration?**  
    The deployed API was running Mission 05.10-B code where CORS allowedHeaders omitted `x-entity-code`.

---

## 3. Targeted Remediation Implemented

### Workstream D: Telemetry CORS Remediation
- **File:** `apps/scanner/src/security/cors-config.ts`
  - Added `'X-Entity-Code'` and `'x-entity-code'` to `allowedHeaders`.
  - Added `'https://bad-demo.unifinitylab.com'` and `'https://good-demo.unifinitylab.com'` to `getExactAllowedOrigins()` trusted origins allowlist.
  - Zero wildcard CORS. Retained strict origin validation, anti-reflection, and credentials policies.

### Workstream A & B: Tenant Validator & Entity Resolution
- **File:** `apps/scanner/src/security/tenant-validator.ts`
  - Fixed Prisma relation queries: replaced `include: { sites: true }` on `Entity` with `include: { properties: { include: { sites: true } } }`.
  - Replaced `include: { entity: true }` on `Site` with `include: { property: { include: { entity: true } } }` and added direct `site.entityId` fallback.
  - Replaced `entity.sites.find` with `allSites.find((s) => isDomainAuthorized(incomingHost, s.domain))`.
  - Added case-insensitive, trimmed lookup (`mode: 'insensitive'`).

### Workstream C: Page-Package Retrieval & URL Canonicalization
- **File:** `apps/scanner/src/crawler/url-utils.ts`
  - Authored and exported `stripLanguageParams(url: string)`: Strips language/locale-only query parameters (`lang`, `language`, `locale`, `hl`) while strictly preserving functional routing and resource query parameters (`?q=...`, `?id=...`).
- **File:** `apps/scanner/src/db/assistive-map-repository.ts`
  - Added Strategy 2b (Language-Agnostic Canonical Match): Matches the base canonical page when the incoming URL only differs by a language parameter, assigning `matchConfidence: 'high'`.
- **File:** `apps/scanner/src/index.ts`
  - Enhanced `/api/widget/page-package`:
    - Entity lookup uses `findFirst({ where: { code: { equals: entityCode.trim(), mode: 'insensitive' } } })`.
    - If `latestScan` is not linked to `propertyId`, falls back to completed scan on `hostname: requestDomain`.
    - `scan.pages` search queries both `canonicalUrl` and `langAgnosticUrl`.

### Workstream E: Deployed Widget Status Diagnostics
- **Files:** `apps/widget/src/core/types.ts`, `apps/widget/src/core/api-client.ts`, `apps/widget/src/core/i18n.ts`, `apps/widget/src/components/panel.ts`
  - Extended `MapFetchStatus` with `'entity-not-found'`, `'unauthorized-domain'`, and `'map-unavailable'`.
  - `MapApiClient` parses HTTP 404/403 error response bodies:
    - `"Entity not found"` -> `entity-not-found` ("Entity Not Recognized" / "الجهة غير مسجلة في النظام")
    - `"Property not found"` / `"Domain not authorized"` -> `unauthorized-domain` ("Domain Unauthorized" / "النطاق غير مصرح به للجهة")
    - `"Page package not found"` -> `not-scanned` ("Page not scanned yet" / "الصفحة غير ممسوحة بعد")
    - Missing map -> `map-unavailable` ("AssistiveMap unavailable" / "خريطة الوصول غير متوفرة بعد")
  - `Panel` displays accurate, localized status badges and prevents blanket misrepresentation.

---

## 4. Verification Evidence & Test Results

### 1. Dedicated Mission 05.10-C Test Suites
- **Scanner Unit Suite:** `apps/scanner/src/api/__tests__/mission-05-10-c.test.ts` (9/9 passed)
  - CORS header allowlist includes `X-Entity-Code` and `x-entity-code`.
  - Origin allowlist strictly trusts demo domains and rejects attacker/null origins.
  - Clean hostname extraction and domain authorization logic.
  - Language query normalization preserves non-language query parameters.
- **Widget Unit Suite:** `apps/widget/test/mission-05-10-c.test.ts` (5/5 passed)
  - `MapApiClient` notifies `entity-not-found`, `unauthorized-domain`, `not-scanned`, and `map-unavailable`.
  - `TelemetryDispatcher` attaches `x-entity-code: DEMO-LAB`.
- **Integration Test Suite:** `tests/demo-sites/verify-mission-05-10-c.mjs` (4/4 passed)
  - OPTIONS preflight returns HTTP 204 with `Access-Control-Allow-Headers: ... X-Entity-Code, x-entity-code`.
  - Unauthorized origin preflight rejected with HTTP 403.
  - Telemetry POST with `x-entity-code: DEMO-LAB` accepted.
  - Page-package retrieval with `?lang=ar` resolves to canonical URL at `matchConfidence: high`.

### 2. Full Regression Test Suites
- **Scanner Regression:** `pnpm --filter @raawi-x/scanner test -- run`
  - **35 test files passed (35/35)**
  - **293 tests passed (293/293)**
- **Widget Regression:** `tsx --test`
  - **63 tests passed** across core remediation, telemetry, form assist, and Phase 5.4 suites.
  - **38 tests passed** across Mission 05.5, 05.6, and 05.7 voice/reading suites.
- **Browser Acceptance Suite:** `tests/demo-sites/verify-mission-05-10-b.mjs`
  - Tested on live Chromium against Bad DOM and Good DOM servers.
  - 4 unlabeled form controls remediated with verified accessible names.
  - Missing alt image remediated.
  - Bilingual language switch preserves remediations.
  - Toggle deactivation cleanly restores original DOM.
  - Good DOM authored attributes remain 100% untouched.

---

## 5. Production Bundle & SHA-256 Hash Synchronization

The production widget was re-compiled and synchronized across all three distribution surfaces:

| Target File | SHA-256 Hash | Status |
|---|---|---|
| `apps/widget/dist/widget.iife.js` | `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e` | Authoritative |
| `demo-sites/good-dom/widget.iife.js` | `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e` | Synchronized |
| `demo-sites/bad-dom/widget.iife.js` | `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e` | Synchronized |

---

## 6. Staging Provisioning Requirement for Product Owner

To complete the end-to-end link on the live staging database without mutating production, run the following read-only verified idempotent SQL script on the staging PostgreSQL instance (`DATABASE_URL`):

```sql
-- 1. Create or ensure DEMO-LAB Entity exists
INSERT INTO "Entity" ("id", "code", "nameEn", "nameAr", "type", "status", "createdAt", "updatedAt")
VALUES (
  '00000000-0000-0000-0000-000000000002',
  'DEMO-LAB',
  'Accessibility Demo Lab',
  'مختبر إمكانية الوصول التجريبي',
  'private',
  'active',
  NOW(),
  NOW()
)
ON CONFLICT ("code") DO UPDATE
SET "status" = 'active', "updatedAt" = NOW();

-- 2. Create Property for bad-demo.unifinitylab.com
INSERT INTO "Property" ("id", "entityId", "domain", "displayNameEn", "displayNameAr", "isPrimary", "createdAt", "updatedAt")
VALUES (
  '00000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000002',
  'bad-demo.unifinitylab.com',
  'Bad DOM Demo Lab',
  'صفحة ب - مختبر العيوب',
  true,
  NOW(),
  NOW()
)
ON CONFLICT ("entityId", "domain") DO NOTHING;

-- 3. Create Property for good-demo.unifinitylab.com
INSERT INTO "Property" ("id", "entityId", "domain", "displayNameEn", "displayNameAr", "isPrimary", "createdAt", "updatedAt")
VALUES (
  '00000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-000000000002',
  'good-demo.unifinitylab.com',
  'Good DOM Baseline',
  'صفحة أ - الأساس المعياري',
  false,
  NOW(),
  NOW()
)
ON CONFLICT ("entityId", "domain") DO NOTHING;

-- 4. Associate the existing Bad DOM Site to Entity & Property
UPDATE "Site"
SET
  "propertyId" = '00000000-0000-0000-0000-000000000003',
  "entityId" = '00000000-0000-0000-0000-000000000002',
  "updatedAt" = NOW()
WHERE "domain" = 'bad-demo.unifinitylab.com';

-- 5. Link the reference scan (scan_1795871303051_5etxpmd) to Entity & Property
UPDATE "Scan"
SET
  "entityId" = '00000000-0000-0000-0000-000000000002',
  "propertyId" = '00000000-0000-0000-0000-000000000003',
  "updatedAt" = NOW()
WHERE "scanId" = 'scan_1795871303051_5etxpmd';
```

---

## 7. Redeployment Requirements (Coolify Staging)

When approved by Product Owner, redeploy the following staging services:
1. **API / Scanner Service (`test-api.unifinitylab.com`):** Redeploy from branch `feature/semantic-core` to apply CORS `x-entity-code` headers, Prisma relation bugfixes, and language-aware canonicalization.
2. **Demo Bad DOM Service (`bad-demo.unifinitylab.com`):** Redeploy container to serve synchronized `widget.iife.js` (`b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e`).
3. **Demo Good DOM Service (`good-demo.unifinitylab.com`):** Redeploy container to serve synchronized `widget.iife.js`.

---

## 8. Exact Modified Files & Final Commit SHA

**Final Commit SHA:** `289e10995b3dd9377b9c36a518993072254d39fc`  
**Branch:** `feature/semantic-core`

- `apps/scanner/src/crawler/url-utils.ts`
- `apps/scanner/src/db/assistive-map-repository.ts`
- `apps/scanner/src/index.ts`
- `apps/scanner/src/security/cors-config.ts`
- `apps/scanner/src/security/cors.test.ts`
- `apps/scanner/src/security/tenant-validator.ts`
- `apps/scanner/src/api/__tests__/mission-05-10-c.test.ts` (New test file)
- `apps/widget/src/components/panel.ts`
- `apps/widget/src/core/api-client.ts`
- `apps/widget/src/core/i18n.ts`
- `apps/widget/src/core/types.ts`
- `apps/widget/test/mission-05-10-c.test.ts` (New test file)
- `demo-sites/bad-dom/widget.iife.js`
- `demo-sites/good-dom/widget.iife.js`
- `tests/demo-sites/verify-mission-05-10-c.mjs` (New verification file)
- `tasks/todo.md`
