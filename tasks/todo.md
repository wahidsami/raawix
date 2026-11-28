# Tasks — Mission 05.10-C: Entity Resolution, Page-Package Retrieval & Telemetry CORS Remediation

**Mission ID:** `RAAWIX-M0510-C`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `3af2362c1d7869bcda4ec49a3bc4431d05c2a411`  

## Implementation Checklist

### Phase 1: Forensic Investigation & Evidence Gathering
- [x] Verify Git baseline HEAD (`3af2362c1d7869bcda4ec49a3bc4431d05c2a411`) and clean working tree.
- [x] Test live staging API (`https://test-api.unifinitylab.com`) for:
  - [x] `GET /api/widget/page-package` with `DEMO-LAB` -> Confirmed HTTP 404 `{"error":"Entity not found for code: DEMO-LAB"}`.
  - [x] `GET /api/widget/page-package` without `entityCode` -> Confirmed HTTP 200 with AssistiveMap for `ccecd810-2174-4945-9203-8b7853c8a873` from `scan_1795871303051_5etxpmd`.
  - [x] `OPTIONS /api/widget/telemetry` preflight -> Confirmed HTTP 204 but `Access-Control-Allow-Headers` lacks `x-entity-code`.
  - [x] `POST /api/widget/telemetry` -> Discovered Prisma schema relation crash in `tenant-validator.ts` (`Unknown field 'entity' for include statement on model 'Site'`).
- [x] Document forensic findings for all 10 questions in Workstream A & B.

### Phase 2: Workstream D — Telemetry CORS Remediation
- [x] In `apps/scanner/src/security/cors-config.ts`:
  - [x] Add `'X-Entity-Code'` and `'x-entity-code'` to `allowedHeaders`.
  - [x] Ensure `getExactAllowedOrigins()` allows staging demo origins `https://bad-demo.unifinitylab.com` and `https://good-demo.unifinitylab.com` as trusted defaults.
- [x] In `apps/scanner/src/security/cors.test.ts`:
  - [x] Add tests verifying preflight OPTIONS with `x-entity-code` and `X-Entity-Code` succeeds with proper `Access-Control-Allow-Headers`.
  - [x] Verify unauthorized origins are strictly rejected.

### Phase 3: Workstream A & B — Tenant Validator & Entity Resolution Fix
- [x] In `apps/scanner/src/security/tenant-validator.ts`:
  - [x] Fix invalid Prisma relations:
    - [x] `include: { sites: true }` on `Entity` -> Fix to `include: { properties: { include: { sites: true } } }`.
    - [x] `include: { entity: true }` on `Site` -> Fix to `include: { property: { include: { entity: true } } }` and support denormalized `site.entityId`.
    - [x] `entity.sites.find` -> Fix to traverse `entity.properties.flatMap(p => p.sites)`.
  - [x] Support case-insensitive and trimmed entity code lookups (`mode: 'insensitive'`).
- [x] Add dedicated unit tests for `tenant-validator.ts` covering database resolution.

### Phase 4: Workstream C — Page-Package Retrieval & URL Canonicalization
- [x] In `apps/scanner/src/index.ts` (`/api/widget/page-package`):
  - [x] Enhance entity code lookup to be case-insensitive and trimmed.
  - [x] Fix property and latestScan lookup so scans matching the domain/seedUrl are matched even when `scan.propertyId` is null.
  - [x] Enhance `scan.pages` search to match base canonical URL when query parameters only contain language/locale switches (`lang`, `locale`, etc.).
- [x] In `apps/scanner/src/db/assistive-map-repository.ts`:
  - [x] Support language-agnostic canonical URL matching (Strategy 2b) maintaining `matchConfidence: 'high'`.
- [x] In `apps/scanner/src/crawler/url-utils.ts`:
  - [x] Provide language-aware canonicalization utility (`stripLanguageParams`) without stripping non-language route query parameters.

### Phase 5: Workstream E — Widget Status Diagnostics & Fallback
- [x] In `apps/widget/src/core/api-client.ts`:
  - [x] Parse error response bodies on 404 / 403 to distinguish:
    - [x] Entity not recognized (`entity-not-found`)
    - [x] Domain unauthorized (`unauthorized-domain`)
    - [x] Page not scanned yet (`not-scanned`)
    - [x] AssistiveMap unavailable (`map-unavailable`)
  - [x] Notify panel with accurate status diagnostics rather than blanket "Page not scanned yet".
- [x] In `apps/widget/src/components/panel.ts` & `i18n.ts`:
  - [x] Display accurate visitor-friendly diagnostic messages based on the granular status.

### Phase 6: Automated Testing & Verification
- [x] Run full scanner tests (`pnpm --filter @raawi-x/scanner test -- run` — 35/35 test files, 293/293 passed).
- [x] Run full widget tests (`tsx --test` test suite — 100% passed across all suites).
- [x] Add dedicated Mission 05.10-C test suites:
  - [x] Scanner: `apps/scanner/src/api/__tests__/mission-05-10-c.test.ts` (9/9 passed).
  - [x] Widget: `apps/widget/test/mission-05-10-c.test.ts` (5/5 passed).
  - [x] Integration: `tests/demo-sites/verify-mission-05-10-c.mjs` (4/4 passed).
- [x] Run Good DOM and Bad DOM acceptance verification (`tests/demo-sites/verify-mission-05-10-b.mjs`).
- [x] Verify production bundle builds and SHA-256 hash synchronization across `apps/widget/dist/`, `demo-sites/good-dom/`, and `demo-sites/bad-dom/` (`b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e`).

### Phase 7: Reporting & Documentation
- [x] Author `RAAWI_X_MISSION_05_10C_COMPLETION_REPORT.md` answering all 14 required reporting items.
- [x] Document exact administrator configuration / staging entity provisioning SQL script for `DEMO-LAB`.
- [x] Commit and push to `feature/semantic-core` (`289e10995b3dd9377b9c36a518993072254d39fc`).

---

## Review & Verification Evidence

1. **Scanner Unit Tests:**
   - 35 test files, 293 tests passed (including `mission-05-10-c.test.ts` 9/9, `cors.test.ts` 12/12, `mission-05-3.test.ts` 12/12).
2. **Widget Tests:**
   - 63 unit/integration tests passed across `phase5-4.test.ts`, `guided-form-assistant.test.ts`, `image-remediation.test.ts`, `mission-05-3.test.ts`, `mission-05-8.test.ts`, `mission-05-9.test.ts`, and `mission-05-10-c.test.ts`.
   - 38 additional tests passed in `mission-05-5.test.ts`, `mission-05-6.test.ts`, `mission-05-7.test.ts`.
3. **Browser Acceptance (`verify-mission-05-10-b.mjs` & `verify-mission-05-10-c.mjs`):**
   - Preflight OPTIONS with `x-entity-code` returned HTTP 204 with `Access-Control-Allow-Headers: Content-Type, X-API-Key, Authorization, DNT, User-Agent, X-Requested-With, If-Modified-Since, Cache-Control, Range, X-Entity-Code, x-entity-code`.
   - Unauthorized origin preflight strictly rejected with HTTP 403.
   - Telemetry POST with `x-entity-code` accepted and correctly scoped.
   - Page-package retrieval with `?lang=ar` resolved to canonical URL without language parameter with `matchConfidence: 'high'`.
   - Safe DOM auto-remediation cleanly applies `#bad-name-input`, `#bad-email-input`, `#bad-program-select`, `#bad-consent` accessible labels and `#fix-hero-img` alt text.
   - Bilingual language switch preserves remediated attributes without duplication or deletion.
   - Full reversion cleans up all attributes with zero residue.
4. **SHA-256 Hash Synchronization:**
   - `apps/widget/dist/widget.iife.js`: `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e`
   - `demo-sites/good-dom/widget.iife.js`: `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e`
   - `demo-sites/bad-dom/widget.iife.js`: `b615f48729f66d30f6444fc8de36a2378889c692975506a7a25f41a64563b07e`

---

# Tasks — Mission 05.10-C1.3.1: Final Scan Ownership Guard

**Mission ID:** `RAAWIX-M05.10-C1.3.1`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `80aed169bf8be434f31c96937f1cbbd25bb92749`  

## Implementation Checklist

### Phase 1: SQL Script Hardening
- [x] In `RAAWI_DEMO_LAB_STAGING_PROVISION.sql`:
  - [x] Implement unified scan-ownership precondition in Section 4a (Bad DOM) before Site checks/mutation.
  - [x] Implement unified scan-ownership precondition in Section 4b (Good DOM) before Site checks/mutation.
  - [x] Reject any non-null `Scan.entityId` not belonging to `DEMO-LAB`.
  - [x] Reject any non-null `Scan.propertyId` not belonging to corresponding demo Property ID.
  - [x] Reject any scan whose referenced `Property` belongs to another entity or another domain.
- [x] In `RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql`:
  - [x] Add `foreign_scans_count` to Query 6 checklist and gate condition (`MUST be 0`).

### Phase 2: Local PostgreSQL 17 Automated Verification
- [x] Implement four focused local tests:
  - [x] Test 1: Good DOM Site missing, existing Good DOM scan has foreign entity -> must abort & rollback.
  - [x] Test 2: Partially unassigned Good DOM Site with foreign Property-linked scan -> must abort & rollback.
  - [x] Test 3: Partially unassigned Bad DOM Site with foreign Property-linked scan -> must abort & rollback.
  - [x] Test 4: Correctly owned and genuinely unassigned scan histories -> must succeed without modifying unrelated associations.
- [x] Execute verification against local PostgreSQL (100% passed, zero defects).

### Phase 3: Git Commit & Remote Push
- [x] Stage modified SQL and task tracking files.
- [x] Commit with clean semantic commit message (`771162f`).
- [x] Push to `origin/feature/semantic-core`.
- [x] Deliver comprehensive audit completion report.
