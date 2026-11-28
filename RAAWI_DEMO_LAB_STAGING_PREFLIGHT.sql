-- ==============================================================================
-- RAAWI X — STAGING DATABASE PREFLIGHT INSPECTION SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
-- Mission: RAAWI-05.10-C1
-- Mode: READ-ONLY (Transaction-free inspection queries)
-- Target Environment: Staging PostgreSQL (test-api.unifinitylab.com)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Check for Existing Entity with code 'DEMO-LAB' or Similar Identifiers
-- ------------------------------------------------------------------------------
SELECT 
    "id", 
    "code", 
    "nameEn", 
    "nameAr", 
    "type", 
    "status", 
    "createdAt", 
    "updatedAt"
FROM "Entity"
WHERE "code" ILIKE 'DEMO-LAB'
   OR "nameEn" ILIKE '%demo%'
   OR "nameAr" ILIKE '%تجريبي%';

-- Expected Outcome:
-- Zero rows (or 1 row if DEMO-LAB was previously partially created).
-- If a row exists with an unrelated name/type, investigate before proceeding.


-- ------------------------------------------------------------------------------
-- 2. Check for Existing Properties for Demo Domains
-- ------------------------------------------------------------------------------
SELECT 
    p."id" AS property_id,
    p."entityId",
    e."code" AS entity_code,
    e."nameEn" AS entity_name,
    p."domain",
    p."displayNameEn",
    p."displayNameAr",
    p."isPrimary",
    p."createdAt"
FROM "Property" p
LEFT JOIN "Entity" e ON p."entityId" = e."id"
WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');

-- Expected Outcome:
-- Zero rows on fresh staging, or 1-2 rows if properties were partially registered.
-- CRITICAL CHECK: Verify that "entityId" is NOT assigned to another live tenant.


-- ------------------------------------------------------------------------------
-- 3. Check for Existing Site Records for Demo Domains
-- ------------------------------------------------------------------------------
SELECT 
    s."id" AS site_id,
    s."domain",
    s."propertyId",
    p."domain" AS property_domain,
    s."entityId",
    e."code" AS entity_code,
    s."createdAt",
    s."updatedAt"
FROM "Site" s
LEFT JOIN "Property" p ON s."propertyId" = p."id"
LEFT JOIN "Entity" e ON s."entityId" = e."id"
WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');

-- Expected Outcome:
-- 1 row for 'bad-demo.unifinitylab.com' with id = 'ccecd810-2174-4945-9203-8b7853c8a873',
-- propertyId = NULL, entityId = NULL.
-- 0 or 1 row for 'good-demo.unifinitylab.com'.


-- ------------------------------------------------------------------------------
-- 4. Check Reference Scan 'scan_1795871303051_5etxpmd' and Associations
-- ------------------------------------------------------------------------------
SELECT 
    sc."id" AS scan_uuid,
    sc."scanId",
    sc."seedUrl",
    sc."hostname",
    sc."status",
    sc."completedAt",
    sc."propertyId",
    p."domain" AS property_domain,
    sc."entityId",
    e."code" AS entity_code
FROM "Scan" sc
LEFT JOIN "Property" p ON sc."propertyId" = p."id"
LEFT JOIN "Entity" e ON sc."entityId" = e."id"
WHERE sc."scanId" = 'scan_1795871303051_5etxpmd';

-- Expected Outcome:
-- Exactly 1 row:
--   scanId: 'scan_1795871303051_5etxpmd'
--   seedUrl: 'https://bad-demo.unifinitylab.com/'
--   hostname: 'bad-demo.unifinitylab.com'
--   status: 'completed'
--   completedAt: '2026-11-28 11:16:18.592' (or similar UTC timestamp)
--   propertyId: NULL
--   entityId: NULL


-- ------------------------------------------------------------------------------
-- 5. Verify AssistiveMap Data Integrity for Reference Scan
-- ------------------------------------------------------------------------------
SELECT 
    pv."id" AS page_version_id,
    pv."canonicalUrl",
    pv."scanId",
    pv."generatedAt",
    am."id" AS assistive_map_id,
    (am."json" IS NOT NULL) AS has_map_json,
    (am."confidenceSummary" IS NOT NULL) AS has_confidence_summary,
    am."json"->'labelOverrides' IS NOT NULL AS has_label_overrides,
    am."json"->'imageDescriptions' IS NOT NULL AS has_image_descriptions
FROM "PageVersion" pv
LEFT JOIN "AssistiveMap" am ON am."pageVersionId" = pv."id"
WHERE pv."scanId" = 'scan_1795871303051_5etxpmd'
   OR pv."canonicalUrl" LIKE '%bad-demo.unifinitylab.com%';

-- Expected Outcome:
-- At least 1 row with has_map_json = true, has_label_overrides = true, has_image_descriptions = true.
-- This confirms the underlying assistive artifacts are intact and awaiting association.
