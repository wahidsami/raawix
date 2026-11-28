-- ==============================================================================
-- RAAWI X — STAGING DATABASE PREFLIGHT INSPECTION SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
-- Mission: RAAWI-05.10-C1.1
-- Mode: READ-ONLY (Transaction-free inspection queries)
-- Target Environment: Staging PostgreSQL (test-api.unifinitylab.com)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Check for Existing Entity with code 'DEMO-LAB' or Name Conflicts
-- ------------------------------------------------------------------------------
SELECT 
    "id" AS entity_id, 
    "code", 
    "nameEn", 
    "nameAr", 
    "type", 
    "status", 
    "createdAt", 
    "updatedAt",
    CASE 
        WHEN "code" = 'DEMO-LAB' AND "type" = 'private' AND "nameEn" = 'Accessibility Demo Lab' THEN 'VALID_FOR_REUSE'
        WHEN "code" = 'DEMO-LAB' THEN 'CONFIG_MISMATCH_BLOCKING'
        ELSE 'NAME_CONFLICT_WARNING'
    END AS preflight_assessment
FROM "Entity"
WHERE "code" ILIKE 'DEMO-LAB'
   OR "nameEn" ILIKE '%Accessibility Demo Lab%'
   OR "nameAr" ILIKE '%مختبر إمكانية الوصول التجريبي%';

-- Expected Outcome:
-- 0 rows on a fresh staging environment.
-- If 1 row exists, preflight_assessment MUST be 'VALID_FOR_REUSE'.
-- If 'CONFIG_MISMATCH_BLOCKING' or 'NAME_CONFLICT_WARNING', STOP and resolve before provisioning.


-- ------------------------------------------------------------------------------
-- 2. Inspect All Property Records for Target Domains (Including NULL Ownership)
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
    p."createdAt",
    CASE 
        WHEN p."entityId" IS NULL THEN 'UNASSIGNED_PROPERTY_BLOCKING'
        WHEN e."code" = 'DEMO-LAB' THEN 'VALID_FOR_REUSE'
        WHEN e."code" IS NOT NULL AND e."code" <> 'DEMO-LAB' THEN 'FOREIGN_OWNED_BLOCKING'
        ELSE 'ORPHANED_PROPERTY_BLOCKING'
    END AS ownership_status
FROM "Property" p
LEFT JOIN "Entity" e ON p."entityId" = e."id"
WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');

-- Expected Outcome:
-- 0 rows on fresh staging.
-- If rows exist, ownership_status MUST be 'VALID_FOR_REUSE'.
-- Any 'BLOCKING' status prevents safe provisioning.


-- ------------------------------------------------------------------------------
-- 3. Inspect All Site Records for Target Domains (Including Ownership Status)
-- ------------------------------------------------------------------------------
SELECT 
    s."id" AS site_id,
    s."domain",
    s."propertyId",
    p."domain" AS property_domain,
    s."entityId",
    e."code" AS entity_code,
    s."createdAt",
    s."updatedAt",
    CASE 
        WHEN s."entityId" IS NULL AND s."propertyId" IS NULL THEN 'UNASSIGNED_READY_FOR_LINK'
        WHEN e."code" = 'DEMO-LAB' AND p."domain" = s."domain" THEN 'VALID_FOR_REUSE'
        WHEN s."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB') THEN 'FOREIGN_ENTITY_BLOCKING'
        WHEN s."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> s."domain") THEN 'MISMATCHED_PROPERTY_BLOCKING'
        ELSE 'UNKNOWN_ANOMALY_BLOCKING'
    END AS site_readiness
FROM "Site" s
LEFT JOIN "Property" p ON s."propertyId" = p."id"
LEFT JOIN "Entity" e ON s."entityId" = e."id"
WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');

-- Expected Outcome:
-- 1 row for 'bad-demo.unifinitylab.com' with site_readiness = 'UNASSIGNED_READY_FOR_LINK'
-- (id = 'ccecd810-2174-4945-9203-8b7853c8a873', propertyId = NULL, entityId = NULL).
-- 0 or 1 row for 'good-demo.unifinitylab.com'.


-- ------------------------------------------------------------------------------
-- 4. Inspect Mandatory Reference Scan 'scan_1795871303051_5etxpmd'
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
    e."code" AS entity_code,
    CASE 
        WHEN sc."status" <> 'completed' THEN 'STATUS_NOT_COMPLETED_BLOCKING'
        WHEN sc."hostname" <> 'bad-demo.unifinitylab.com' THEN 'HOSTNAME_MISMATCH_BLOCKING'
        WHEN sc."seedUrl" NOT LIKE '%bad-demo.unifinitylab.com%' THEN 'SEED_URL_MISMATCH_BLOCKING'
        WHEN sc."entityId" IS NULL AND sc."propertyId" IS NULL THEN 'UNASSIGNED_READY_FOR_LINK'
        WHEN e."code" = 'DEMO-LAB' AND p."domain" = 'bad-demo.unifinitylab.com' THEN 'ALREADY_CORRECTLY_LINKED'
        ELSE 'FOREIGN_ASSOCIATION_BLOCKING'
    END AS scan_readiness
FROM "Scan" sc
LEFT JOIN "Property" p ON sc."propertyId" = p."id"
LEFT JOIN "Entity" e ON sc."entityId" = e."id"
WHERE sc."scanId" = 'scan_1795871303051_5etxpmd';

-- Expected Outcome:
-- Exactly 1 row with scan_readiness IN ('UNASSIGNED_READY_FOR_LINK', 'ALREADY_CORRECTLY_LINKED').
-- If 0 rows return, provisioning CANNOT proceed because scan association is mandatory.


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


-- ------------------------------------------------------------------------------
-- 6. Comprehensive Preflight Gate Checklist
-- ------------------------------------------------------------------------------
SELECT 
    (SELECT COUNT(*) FROM "Entity" WHERE "code" = 'DEMO-LAB') AS existing_demo_entities,
    (SELECT COUNT(*) FROM "Property" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND "entityId" IS NULL) AS unassigned_properties_count,
    (SELECT COUNT(*) FROM "Property" p JOIN "Entity" e ON p."entityId" = e."id" WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND e."code" <> 'DEMO-LAB') AS foreign_properties_count,
    (SELECT COUNT(*) FROM "Site" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')) AS demo_sites_count,
    (SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd' AND "status" = 'completed') AS mandatory_reference_scan_found;

-- Gate Conditions for Provisioning Authorization:
-- - existing_demo_entities: 0 or 1
-- - unassigned_properties_count: 0 (If > 0, manual investigation required)
-- - foreign_properties_count: 0 (MUST be 0; > 0 indicates another tenant owns domain)
-- - demo_sites_count: 1 or 2 (Site record for bad-demo exists)
-- - mandatory_reference_scan_found: MUST be 1
