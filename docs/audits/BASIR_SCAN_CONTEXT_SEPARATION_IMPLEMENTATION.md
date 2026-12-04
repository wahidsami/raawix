# BASIR-SCAN-CONTEXT-SEPARATION-01
## Architectural Separation of On-the-fly Scans and Registered Entity Scans

**Project:** Basir (formerly Raawi X)  
**Agent:** Hydrogen  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `8f5ce77dc611ced5bca05cc2bbcd5a868da9e561`  
**Date:** 2026-12-05

---

## 1. Architecture Before and After

- **Before:** Global `/scans/new` (`NewScanPage.tsx`) exposed optional Entity/Property selectors (`?entityId=`), `Scan` had no authoritative `scanContext` column, `JobQueue` stripped `entityId`/`propertyId` from `normalizedRequest`, `ReportGenerator` persisted `Site` by globally-unique `domain`, and `/api/widget/page-package` could miss scans with `propertyId: null` or collide across entities sharing a domain.
- **After:** Basir enforces two strictly isolated scanning contexts:
  1. **`ON_THE_FLY`:** Independent accessibility assessments launched from `/scans/new` (`POST /api/scans/start` / `POST /api/scans/:scanId/init`). Never accepts `entityId`/`propertyId`, never writes `Site`/`PageVersion`/`AssistiveMap`, never appears in entity scan history or entity analytics, and lives in the dedicated **On-the-fly Scans** section (`/scans`).
  2. **`ENTITY_PROPERTY`:** Authorized partner operations launched exclusively from `Entities → Entity Details → Sites & URLs → Start Scan` (`POST /api/entities/:id/properties/:propertyId/scans/init` and `/start`). Validates Entity, Property, ownership (`property.entityId === entity.id`), and URL domain match, persists `scanContext = 'ENTITY_PROPERTY'`, isolates `Site` per `propertyId`, and gates AssistiveMap generation on verified `ENTITY_PROPERTY` provenance.

## 2. On-the-fly & Entity Scan Request Flows

- **On-the-fly Flow:** `NewScanPage.tsx` → `POST /api/scans/start` → `validateOnTheFlyScanInput()` (rejects `entityId`/`propertyId` with HTTP 400) → `JobQueue.addJob({ ..., scanContext: 'ON_THE_FLY' })` → `ScanRepository.createScan` (`entityId: null, propertyId: null, scanContext: 'ON_THE_FLY'`).
- **Registered Entity Flow:** `EntityDetailPage.tsx` → `ScanMonitorModal.tsx` → `POST /api/entities/:id/properties/:propertyId/scans/init` & `POST /api/entities/:id/properties/:propertyId/scans/start` → `validateEntityPropertyScanInput()` (checks Entity 404, Property 404, `property.entityId === entity.id` 403, `doesSeedUrlMatchPropertyDomain` 400) → `ScanRepository.createScan` (`entityId, propertyId, scanContext: 'ENTITY_PROPERTY'`).

## 3. Authoritative Scan-Context Implementation

- Added `ScanContext` enum (`ON_THE_FLY`, `ENTITY_PROPERTY`, `LEGACY_UNCLASSIFIED`) to [schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma#L17-L23) and `Scan.scanContext` (`@default(ON_THE_FLY)`).
- Created [scan-context.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scan-context.ts) with `validateOnTheFlyScanInput`, `validateEntityPropertyScanInput`, `doesSeedUrlMatchPropertyDomain`, and `resolveAuthoritativeScanContext`.
- The worker (`JobQueue.getAuthoritativeReportOptions` in [job-queue.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/job-queue.ts)) reads `scanContext`, `entityId`, and `propertyId` directly from PostgreSQL (`prisma.scan.findUnique`) rather than trusting client-supplied context.

## 4. Frontend Changes & Navigation Changes

- [en.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/en.json), [ar.json](file:///d:/Waheed/RaawiX/apps/report-ui/src/i18n/locales/ar.json), and [route-titles.ts](file:///d:/Waheed/RaawiX/apps/report-ui/src/utils/route-titles.ts): Renamed `/scans` to **On-the-fly Scans** / **الفحوصات الفورية** and `/scans/new` to **New On-the-fly Scan** / **فحص فوري جديد** (1070 EN/AR keys verified in parity).
- [NewScanPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/NewScanPage.tsx): Removed Entity/Property selectors, `?entityId=` preselection, and Layer 3 AssistiveMap toggle; added `onTheFlyNotice` banner.
- [ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx): Queries `scanContext: 'ON_THE_FLY'` and removed the `advancedStartHere` entity/property modal trigger.
- [EntityDetailPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/EntityDetailPage.tsx): Filters Entity Scans by `entityId` + `scanContext: 'ENTITY_PROPERTY'`, and Assistive Maps by `entityId` (`map.entityId === id`).
- [ScanMonitorModal.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/components/ScanMonitorModal.tsx) & [api.ts](file:///d:/Waheed/RaawiX/apps/report-ui/src/lib/api.ts): Routes entity property scans to `/api/entities/:id/properties/:propertyId/scans/{init,start}`.

## 5. Backend & Worker Changes

- [index.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/index.ts): Hardened `/api/scans/start`, `/api/scan`, and `/api/scans/:scanId/init` as strictly `ON_THE_FLY`; added `/api/entities/:id/properties/:propertyId/scans/init` and `/start`.
- [scan-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/scan-repository.ts): Persists `scanContext` and enforces `entityId: null, propertyId: null` for `ON_THE_FLY`.
- [dashboard.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/dashboard.ts) & [entities.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/entities.ts): Enforces `scanContext: 'ENTITY_PROPERTY'` for entity scans, entity compliance scores, and entity Assistive Maps.

## 6. AssistiveMap Generation Controls

- [report-generator.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/runner/report-generator.ts): Enforces a centralized gate in both `generateReport` and `generateAssistiveMapForPage`:
  - `scanContext !== 'ENTITY_PROPERTY' || !entityId || !propertyId` skips AssistiveMap generation and DB writes completely.
  - Verifies `Property.entityId === entityId` in DB before persisting `Site`, `PageVersion`, or `AssistiveMap`.

## 7. `Site` / `PageVersion` / `AssistiveMap` Ownership Design

- Removed `@unique` from `Site.domain` and added `@unique` on `Site.propertyId` in [schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma).
- Added `getOrCreateSiteForProperty(domain, propertyId, entityId)` in [assistive-map-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/assistive-map-repository.ts), isolating each registered property's `Site`, `PageVersion`, and `AssistiveMap` even when two entities register the same domain.
- Updated [entities.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/entities.ts) and [scan-detail.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/scan-detail.ts) to resolve `Site` by `propertyId` rather than `findUnique({ where: { domain } })`.

## 8. Prisma Schema & Migration Details

- Migration: [migration.sql](file:///d:/Waheed/RaawiX/apps/scanner/prisma/migrations/20261205000000_scan_context_separation/migration.sql)
  - Non-destructive: creates `ScanContext` enum, adds `Scan.scanContext`, conservatively backfills historical rows, sets default `ON_THE_FLY` for new rows, drops `Site_domain_key`, and creates unique index `Site_propertyId_key`.

## 9. Historical-Data Handling

- Valid `entityId` + `propertyId` (`Property.entityId = Scan.entityId`) → `ENTITY_PROPERTY`
- `entityId IS NULL AND propertyId IS NULL` → `ON_THE_FLY`
- Partial/mismatched ownership (`entityId` without `propertyId`, or mismatched `entityId`) → `LEGACY_UNCLASSIFIED` (preserved in DB, excluded from entity analytics and widget resolution).

## 10. Widget Resolution Changes

- [widget-package-resolver.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/widget-package-resolver.ts) & `/api/widget/page-package` in [index.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/index.ts):
  - Queries `latestScan` strictly with `{ propertyId: property.id, entityId: entity.id, scanContext: 'ENTITY_PROPERTY', status: 'completed' }` (no `hostname` fallback).
  - Resolves `Site` strictly by `{ propertyId }` and `PageVersion` strictly by `{ siteId: site.id, scanId: latestScanId }` with fingerprint verification (fails closed on mismatch or missing provenance).

## 11. Test Results & 12. Build / Lint Results

- **Verified through automated tests:**
  - `pnpm --filter @raawi-x/scanner exec vitest run src/api/widget-package-resolver.test.ts src/api/scan-context-separation.test.ts` → **2 test files passed, 11 tests passed** (`6` in `widget-package-resolver.test.ts`, `5` in `scan-context-separation.test.ts`).
  - EN/AR locale key parity check (`en.json` vs `ar.json`) → **1070 keys, 0 missing**.
- **Verified locally (builds & type-checks):**
  - `pnpm --filter @raawi-x/scanner exec prisma generate` → exited `0`.
  - `pnpm --filter @raawi-x/scanner build` (`tsc -b && copy-static-assets`) → exited `0`.
  - `pnpm --filter @raawi-x/report-ui exec tsc --noEmit` → exited `0`.
  - `pnpm --filter @raawi-x/report-ui build` (`tsc -b && vite build`) → exited `0`.
- **Not verified in this run:** Live staging acceptance tests (deferred until PO redeploys and confirms).

## 13. Deployment Sequence & 14. Rollback / Recovery Plan

1. **Pre-deploy DB backup** of staging PostgreSQL.
2. **Apply Prisma migration:** Run `prisma migrate deploy` on `@raawi-x/scanner` (`20261205000000_scan_context_separation` is non-destructive).
3. **Redeploy Coolify resources:**
   - `@raawi-x/scanner` (API + BullMQ worker)
   - `@raawi-x/report-ui` (Frontend)
4. **Rollback:** Restore pre-deploy DB snapshot (or re-add `Site_domain_key` only if no duplicate domains exist and drop `Scan.scanContext` / `Site_propertyId_key`) and roll back Coolify images to `8f5ce77`.

## 15. Remaining Risks & Limitations

- Legacy `Site` rows with `propertyId: null` remain preserved in PostgreSQL and are intentionally excluded from `ENTITY_PROPERTY` widget resolution until a new `ENTITY_PROPERTY` scan creates/populates the property-owned `Site`.
- `good-demo.unifinitylab.com` (`DEMO-LAB`) still requires separate staging DB / entity configuration.

## 16. Exact Changed Files

- `apps/scanner/prisma/schema.prisma`
- `apps/scanner/prisma/migrations/20261205000000_scan_context_separation/migration.sql`
- `apps/scanner/src/api/scan-context.ts`
- `apps/scanner/src/api/scan-context-separation.test.ts`
- `apps/scanner/src/api/widget-package-resolver.ts`
- `apps/scanner/src/api/widget-package-resolver.test.ts`
- `apps/scanner/src/api/dashboard.ts`
- `apps/scanner/src/api/entities.ts`
- `apps/scanner/src/api/scan-detail.ts`
- `apps/scanner/src/db/assistive-map-repository.ts`
- `apps/scanner/src/db/scan-repository.ts`
- `apps/scanner/src/runner/report-generator.ts`
- `apps/scanner/src/job-queue.ts`
- `apps/scanner/src/index.ts`
- `apps/report-ui/src/i18n/locales/en.json`
- `apps/report-ui/src/i18n/locales/ar.json`
- `apps/report-ui/src/utils/route-titles.ts`
- `apps/report-ui/src/lib/api.ts`
- `apps/report-ui/src/pages/NewScanPage.tsx`
- `apps/report-ui/src/pages/ScansPage.tsx`
- `apps/report-ui/src/pages/EntityDetailPage.tsx`
- `apps/report-ui/src/components/ScanMonitorModal.tsx`
- `docs/audits/BASIR_SCAN_CONTEXT_SEPARATION_IMPLEMENTATION.md`
