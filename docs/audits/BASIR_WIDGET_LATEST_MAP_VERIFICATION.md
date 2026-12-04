# BASIR-WIDGET-LATEST-MAP-VERIFICATION-01
## Verify Latest Completed Scan and AssistiveMap Provenance

**Project:** Basir (formerly Raawi X)  
**Agent:** Hydrogen  
**Branch:** `feature/semantic-core`  
**HEAD SHA:** `ee2779c7563813cf5254f0295ccfc181f968f2c2`  
**Mission Type:** Read-only database and runtime provenance verification  
**Date:** 2026-12-05

---

## 1. Executive Summary

**Final Decision:** **`INCONCLUSIVE — Insufficient Provenance`**

From the live runtime endpoint (`https://test-api.unifinitylab.com/api/widget/page-package`) and repository source code, we verified two key facts:
1. **`PageVersion.generatedAt` is an original creation timestamp (`@default(now())`), not a last-updated timestamp.** In [assistive-map-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/assistive-map-repository.ts#L62-L82), `getOrCreatePageVersion()` upserts on `@@unique([siteId, canonicalUrl, fingerprintHash])` and updates `finalUrl`, `scanId`, and `updatedAt`, leaving `generatedAt` unchanged when a page's `fingerprintHash` matches an existing `PageVersion`. Thus, an older `generatedAt` (`2026-11-28T11:16:18.592Z`) does **not** by itself prove staleness.
2. **The `BASIR-WIDGET-ASSISTIVEMAP-REPAIR-01` API changes are live on `test-api.unifinitylab.com`**, evidenced by the live payload now returning a populated `fingerprint` object (`mainTextHash: 611ff019f3e51f28984736a5e1e9d1ee5edc3c65e5e32549a26310638ab79b99`) alongside `scanTimestamp: "2026-12-03T01:56:41.535Z"` and `imageArtifactPath` referencing `/app/apps/scanner/output/scan_1796420265368_8wsi2fr/...`.

However, **direct read-only access to the remote staging PostgreSQL database backing `test-api.unifinitylab.com` is not available from this workspace**:
- The local configured `DATABASE_URL` (`localhost:5432/raawi_x`) contains `0` scans and `site: null` for `ccecd810-2174-4945-9203-8b7853c8a873` / `bad-demo.unifinitylab.com`.
- `GET https://test-api.unifinitylab.com/api/scans?limit=20` returns `HTTP 401 Unauthorized`.

Without read-only access to the staging database (or an authenticated `/api/scans` export), we cannot inspect the 14 scan-history rows (including December 4 entries such as `testing with progress bar2` and `testing with progress bar`), confirm which `scanId` owns `2026-12-03T01:56:41.535Z` vs. any December 4 scans, or verify the exact staging `PageVersion.scanId`, `PageVersion.updatedAt`, and `AssistiveMap.id` rows. Per mission rules, an inconclusive database provenance check cannot be classified as a pass.

---

## 2. Latest Bad DOM Scan Identification (Phase A)

- **Target Identity:**
  - Entity Code: `RAAWI-4KCPUS` (`entityId: 49b826c6-1e01-4124-8f2b-891d9a2ad875`)
  - Site ID: `ccecd810-2174-4945-9203-8b7853c8a873`
  - Property ID: `ad7e8b87-27c9-4838-9719-8b170ce1352b`
  - Domain: `bad-demo.unifinitylab.com`
- **Local DB Check Result:**
  - Querying `prisma.site.findUnique({ where: { id: 'ccecd810-2174-4945-9203-8b7853c8a873' } })` and `prisma.scan.findMany({ where: { OR: [{ propertyId: 'ad7e8b87-27c9-4838-9719-8b170ce1352b' }, { hostname: 'bad-demo.unifinitylab.com' }] } })` against `localhost:5432/raawi_x` returned `site: null`, `scansCount: 0`.
- **Live Staging API Observation:**
  - `GET https://test-api.unifinitylab.com/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F&entityCode=RAAWI-4KCPUS` returns `scanTimestamp: "2026-12-03T01:56:41.535Z"`.
  - Because `index.ts:1201–1212` queries `prisma.scan.findFirst({ where: { propertyId: property.id, status: 'completed' }, orderBy: { completedAt: 'desc' } })`, the staging API currently resolves `2026-12-03T01:56:41.535Z` as the latest `completed` scan for `propertyId: ad7e8b87-27c9-4838-9719-8b170ce1352b`.
- **Gap:** Cannot enumerate all completed scans in staging DB without staging `DATABASE_URL` or API auth token.

---

## 3. December 3–4 Scan History Reconciliation (Phase B)

**Blocked — Staging DB & Authenticated API Unavailable:**
- `GET https://test-api.unifinitylab.com/api/scans?limit=20` returned `HTTP 401 Unauthorized`.
- Staging PostgreSQL is not reachable from the local `.env` (`localhost:5432/raawi_x`).
- Consequently, we cannot verify in staging whether the December 4 scan-history entries (`testing with progress bar2`, `testing with progress bar`, etc.):
  1. Are associated with a different `propertyId` / `hostname`,
  2. Have a non-`completed` status (`failed`, `running`, `cancelled`), or
  3. Belong to `bad-demo.unifinitylab.com` with `completedAt` missing or `propertyId: null` (note: `index.ts:1215–1228` only falls back to `hostname: requestDomain` if `propertyId` has **zero** completed scans, so once `ad7e8b87-27c9-4838-9719-8b170ce1352b` has at least one completed scan, any scan with `propertyId: null` and `hostname: 'bad-demo.unifinitylab.com'` is ignored by `latestScan`!).

---

## 4. PageVersion Inventory (Phase C)

**Blocked for Staging Rows — Local DB Empty:**
- Cannot list staging `PageVersion` rows (`id`, `siteId`, `canonicalUrl`, `scanId`, `generatedAt`, `updatedAt`, `assistiveMap.id`) or the `Page` row for `latestScanId` because staging PostgreSQL is inaccessible from this environment.

---

## 5. AssistiveMap Association (Phase E — Partial via Live API)

From the live `GET /api/widget/page-package` response (`2026-12-05T00:50Z`), the returned `assistiveMap` contains:
- `imageDescriptions`: `1` (`#fix-hero-img`, `confidence: "medium"`, `source: "openai"`, `imageArtifactPath: "/app/apps/scanner/output/scan_1796420265368_8wsi2fr/pages/1/vision/images/img-src-1e562fbd03efc8c3.png"`)
- `labelOverrides`: `4` (`#bad-consent`, `#bad-name-input`, `#bad-email-input`, `#bad-program-select`, all `confidence: "high"`)
- `actionIntents`: `13` (all `confidence: "high"`)
- `forms`: `1` (`formId: "form_assistance-form-bad"`, `scopeSelector: "#assistance-form-bad"`, `4` fields)
- `guidance`: `null`
- `issuesSummary`: `{ total: 0, critical: 0, important: 0 }`

**Gap:** Cannot compare these fields against the staging `AssistiveMap` and `PageVersion` table rows directly without staging DB access.

---

## 6. `generatedAt` Semantics (Phase D)

**Confirmed from Source Code — Option A (Original Creation Timestamp of Reusable `PageVersion`):**
1. **Schema ([schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma#L293-L311)):**
   - `PageVersion` defines `@@unique([siteId, canonicalUrl, fingerprintHash])`.
   - `generatedAt DateTime @default(now())`
   - `updatedAt DateTime @updatedAt`
2. **Write/Update Path ([assistive-map-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/assistive-map-repository.ts#L49-L84)):**
   - `getOrCreatePageVersion()` uses `prisma.pageVersion.upsert` keyed on `siteId_canonicalUrl_fingerprintHash`:
     - `create` initializes `generatedAt` to `now()`.
     - `update` sets `{ finalUrl, scanId, updatedAt: new Date() }` — **it does not modify `generatedAt`**.
3. **Meaning:**
   - When a later scan encounters the same `(siteId, canonicalUrl, fingerprintHash)`, the existing `PageVersion` row is reused, `scanId` is updated to the new scan's ID, `updatedAt` is refreshed, and `generatedAt` remains the original creation date (`2026-11-28T11:16:18.592Z`).
   - **Note:** `/api/widget/page-package` ([index.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/index.ts#L1311)) serializes `generatedAt: pageVersion?.generatedAt || null` and does not expose `pageVersion.updatedAt`, which makes reused `PageVersion` rows look unchanged by timestamp alone.

---

## 7. Resolver Source Analysis (Phase F — Hardened in `BASIR-WIDGET-PROVENANCE-HARDENING-01`)

Inspected and hardened [widget-package-resolver.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/widget-package-resolver.ts) and [index.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/index.ts#L1140-L1331):

1. **Latest Completed Scan Filtering (`index.ts:1201–1228`):**
   - Queries `prisma.scan.findFirst({ where: { propertyId: property.id, status: 'completed' }, orderBy: { completedAt: 'desc' } })`.
   - Falls back to `hostname: requestDomain` only if `propertyId` has no completed scans at all.
2. **Site/Domain Scoping (`widget-package-resolver.ts:87–102`):**
   - Scopes `PageVersion` lookup to `site.id` matching `requestDomain`.
3. **Hardened `scanId` & Legacy Fallback Policy (`widget-package-resolver.ts:116–188`, `index.ts:1237–1266`):**
   - Step 1 queries `PageVersion` with `siteId: site.id` AND `scanId: latestScanId`, ordered deterministically by `[{ updatedAt: 'desc' }, { generatedAt: 'desc' }]` (never `generatedAt` alone).
   - Step 2 only considers legacy unbound rows (`scanId: null`) that **also** match the exact `fingerprintHash` computed from `matchedScanPage.pageFingerprintJson` via `AssistiveMapGenerator.computeFingerprintHash()`.
   - Historical `PageVersion` rows explicitly bound to a different `scanId` are **never** selected.
   - When `latestScan` exists and `resolveLatestScanPageVersion()` returns `null`, `index.ts` no longer falls back to `assistiveMapRepository.findPageVersionByUrl()` — instead it returns an unavailable/unverified map state (`assistiveMap: null`, `fingerprint: null`, `matchConfidence: 'low'`).
4. **Structured Provenance Observability (`widget-package-resolver.ts`):**
   - Emits internal `StructuredLogger` diagnostics (`latestScanId`, `pageVersionId`, `pageVersionScanId`, `generatedAt`, `updatedAt`, `fingerprintMatch`, `outcome`) without exposing internal DB IDs in the public `/api/widget/page-package` response.
5. **Fingerprint Provenance (`widget-package-resolver.ts:194–210`):**
   - Uses `guidance.pageFingerprint` if present, otherwise falls back to `matchedScanPage.pageFingerprintJson` only if `matchedPageVersionUrl` matches one of `[page.canonicalUrl, page.url, page.finalUrl]`.

---

## 8. Live API Payload Comparison (Phase E)

Live response captured from `GET https://test-api.unifinitylab.com/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F&entityCode=RAAWI-4KCPUS`:

| Field | Live API Value |
|---|---|
| `entityCode` | `RAAWI-4KCPUS` |
| `siteId` | `ccecd810-2174-4945-9203-8b7853c8a873` |
| `propertyId` | `ad7e8b87-27c9-4838-9719-8b170ce1352b` |
| `propertyDomain` | `bad-demo.unifinitylab.com` |
| `matchedUrl` | `https://bad-demo.unifinitylab.com/` |
| `matchConfidence` | `high` |
| `scanTimestamp` | `2026-12-03T01:56:41.535Z` |
| `generatedAt` | `2026-11-28T11:16:18.592Z` |
| `fingerprint.mainTextHash` | `611ff019f3e51f28984736a5e1e9d1ee5edc3c65e5e32549a26310638ab79b99` |
| `imageDescriptions` count | `1` (`#fix-hero-img`, `imageArtifactPath` -> `scan_1796420265368_8wsi2fr`) |
| `labelOverrides` count | `4` |
| `actionIntents` count | `13` |
| `forms` count | `1` (`4` fields) |
| `guidance` | `null` |
| `issuesSummary` | `{ total: 0, critical: 0, important: 0 }` |

---

## 9. Final Decision

**`INCONCLUSIVE — Insufficient Provenance`**

- **Why not `PASS`:** We do not have read-only access to the remote staging PostgreSQL database (or an authenticated `/api/scans` token) to verify the 14 scans, the December 4 scan-history records, and the exact staging `PageVersion` (`scanId`, `updatedAt`) and `AssistiveMap` rows.
- **Why not `FAIL`:** No evidence proves a stale `PageVersion` is selected; in fact, `generatedAt` (`2026-11-28T11:16:18.592Z`) is explained by `getOrCreatePageVersion()` reusing the `PageVersion` row without updating `generatedAt`.

---

## 10. Safe Method for Product Owner Staging Verification

To resolve the staging scan-to-`PageVersion` linkage without exposing database credentials in source files or chat:

1. **Via Authenticated Dashboard / API:**
   - Sign in to the staging Basir dashboard (`report-ui`) and inspect the Scan History / Scan Detail view for `bad-demo.unifinitylab.com` (`propertyId: ad7e8b87-27c9-4838-9719-8b170ce1352b`), or call `GET https://test-api.unifinitylab.com/api/scans` using an authorized bearer/session token to inspect the `scanId`, `propertyId`, `hostname`, `status`, and `completedAt` of the 14 scans (including December 4 entries).
2. **Via Authorized Read-Only Query in Coolify / Staging DB Console:**
   - Run a `BEGIN READ ONLY` transaction against staging PostgreSQL:
     ```sql
     BEGIN READ ONLY;
     SELECT "scanId", "propertyId", "hostname", "status", "startedAt", "completedAt"
     FROM "Scan"
     WHERE "propertyId" = 'ad7e8b87-27c9-4838-9719-8b170ce1352b'
        OR "hostname" = 'bad-demo.unifinitylab.com'
     ORDER BY "completedAt" DESC NULLS LAST;

     SELECT pv.id, pv."siteId", pv."canonicalUrl", pv."scanId", pv."fingerprintHash", pv."generatedAt", pv."updatedAt", am.id AS "assistiveMapId"
     FROM "PageVersion" pv
     LEFT JOIN "AssistiveMap" am ON am."pageVersionId" = pv.id
     WHERE pv."siteId" = 'ccecd810-2174-4945-9203-8b7853c8a873'
     ORDER BY pv."updatedAt" DESC;
     COMMIT;
     ```
3. **Structured Resolver Logs:**
   - After redeploying `@raawi-x/scanner`, trigger a widget load on `https://bad-demo.unifinitylab.com/` and inspect the scanner container logs for `"Widget PageVersion provenance resolved"` to observe `latestScanId`, `pageVersionId`, `pageVersionScanId`, `generatedAt`, `updatedAt`, `fingerprintMatch`, and `outcome`.

---

## 11. Exact Source References

- [apps/scanner/prisma/schema.prisma](file:///d:/Waheed/RaawiX/apps/scanner/prisma/schema.prisma#L293-L320)
- [apps/scanner/src/db/assistive-map-repository.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/db/assistive-map-repository.ts#L49-L240)
- [apps/scanner/src/api/widget-package-resolver.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/api/widget-package-resolver.ts#L20-L132)
- [apps/scanner/src/index.ts](file:///d:/Waheed/RaawiX/apps/scanner/src/index.ts#L1140-L1331)

---

## 12. Git Baseline and Final Status

- **Branch:** `feature/semantic-core`
- **HEAD SHA (Before & After):** `ee2779c7563813cf5254f0295ccfc181f968f2c2`
- **Changes Made:** Created `docs/audits/BASIR_WIDGET_LATEST_MAP_VERIFICATION.md` only; zero application source changes, zero DB mutations, zero commits/pushes.
