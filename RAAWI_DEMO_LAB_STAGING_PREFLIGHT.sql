-- ==============================================================================
-- RAAWI X — STAGING DATABASE PREFLIGHT INSPECTION SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
-- Mission: RAAWI-05.10-C1.3 (Final Execution Readiness Corrections)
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
        WHEN "code" = 'DEMO-LAB' 
         AND "type" = 'private' 
         AND "nameEn" = 'Accessibility Demo Lab' 
         AND "status" IN ('active', 'onboarding') THEN 'VALID_FOR_REUSE'
        WHEN "code" = 'DEMO-LAB' THEN 'CONFIG_MISMATCH_BLOCKING'
        ELSE 'NAME_CONFLICT_WARNING'
    END AS preflight_assessment
FROM "Entity"
WHERE "code" ILIKE 'DEMO-LAB'
   OR "nameEn" ILIKE '%Accessibility Demo Lab%'
   OR "nameAr" ILIKE '%مختبر إمكانية الوصول التجريبي%';

-- Expected Outcome:
-- 0 rows on fresh staging.
-- If 1 row exists, preflight_assessment MUST be 'VALID_FOR_REUSE'.
-- Status 'active' and 'onboarding' are both valid states for the demo entity.
-- If 'CONFIG_MISMATCH_BLOCKING' or 'NAME_CONFLICT_WARNING', STOP.


-- ------------------------------------------------------------------------------
-- 2. Inspect All Property Records for Both Target Domains
-- ------------------------------------------------------------------------------
SELECT 
    p."id" AS property_id,
    p."domain",
    p."entityId",
    e."code" AS entity_code,
    e."nameEn" AS entity_name,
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
WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY p."domain";

-- Expected Outcome:
-- 0 rows on fresh staging.
-- If rows exist, ownership_status MUST be 'VALID_FOR_REUSE'.


-- ------------------------------------------------------------------------------
-- 3. Dedicated Inspection: Bad DOM & Good DOM Site Records & Consistency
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
WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY s."domain";

-- Expected Outcome:
-- Bad DOM: Exactly 1 row ('bad-demo.unifinitylab.com') with site_readiness IN ('UNASSIGNED_READY_FOR_LINK', 'VALID_FOR_REUSE').
-- Good DOM: 0 or 1 row ('good-demo.unifinitylab.com'). If 1 row exists, site_readiness MUST be 'UNASSIGNED_READY_FOR_LINK' or 'VALID_FOR_REUSE'.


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
        WHEN sc."status" IS DISTINCT FROM 'completed' THEN 'STATUS_NOT_COMPLETED_BLOCKING'
        WHEN sc."hostname" IS DISTINCT FROM 'bad-demo.unifinitylab.com' THEN 'HOSTNAME_MISMATCH_BLOCKING'
        WHEN sc."seedUrl" IS DISTINCT FROM 'https://bad-demo.unifinitylab.com/' 
         AND sc."seedUrl" IS DISTINCT FROM 'https://bad-demo.unifinitylab.com' THEN 'SEED_URL_MISMATCH_BLOCKING'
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
-- 6. Comprehensive Preflight Gate Checklist (Full Coverage for Bad & Good DOM)
-- ------------------------------------------------------------------------------
SELECT 
    -- Entity Checks
    (SELECT COUNT(*) FROM "Entity" WHERE "code" = 'DEMO-LAB') AS existing_demo_entities,
    
    -- Property Checks per Domain
    (SELECT COUNT(*) FROM "Property" WHERE "domain" = 'bad-demo.unifinitylab.com') AS bad_properties_count,
    (SELECT COUNT(*) FROM "Property" WHERE "domain" = 'good-demo.unifinitylab.com') AS good_properties_count,
    (SELECT COUNT(*) FROM "Property" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND "entityId" IS NULL) AS unassigned_properties_count,
    (SELECT COUNT(*) FROM "Property" p JOIN "Entity" e ON p."entityId" = e."id" WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND e."code" <> 'DEMO-LAB') AS foreign_properties_count,
    
    -- Site Checks per Domain
    (SELECT COUNT(*) FROM "Site" WHERE "domain" = 'bad-demo.unifinitylab.com') AS bad_sites_count,
    (SELECT COUNT(*) FROM "Site" WHERE "domain" = 'good-demo.unifinitylab.com') AS good_sites_count,
    (SELECT COUNT(*) FROM "Site" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND ("entityId" IS NULL OR "propertyId" IS NULL)) AS unassigned_sites_count,
    (SELECT COUNT(*) FROM "Site" s LEFT JOIN "Entity" e ON s."entityId" = e."id" WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND s."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) AS foreign_sites_count,
    
    -- Scan Checks per Domain
    (SELECT COUNT(*) 
     FROM "Scan" sc
     LEFT JOIN "Property" p ON sc."propertyId" = p."id"
     LEFT JOIN "Entity" se ON sc."entityId" = se."id"
     LEFT JOIN "Entity" pe ON p."entityId" = pe."id"
     WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
       AND (
           (sc."entityId" IS NOT NULL AND (se."code" IS NULL OR se."code" <> 'DEMO-LAB')) OR
           (sc."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> sc."hostname")) OR
           (p."entityId" IS NOT NULL AND (pe."code" IS NULL OR pe."code" <> 'DEMO-LAB'))
       )
    ) AS foreign_scans_count,
    
    -- Mandatory Scan Check
    (SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd' AND "status" = 'completed') AS mandatory_reference_scan_found;

-- Gate Conditions for Provisioning Authorization:
-- - existing_demo_entities: 0 or 1
-- - bad_properties_count: 0 or 1 (Must be <= 1)
-- - good_properties_count: 0 or 1 (Must be <= 1)
-- - unassigned_properties_count: MUST be 0
-- - foreign_properties_count: MUST be 0
-- - bad_sites_count: MUST be 1
-- - good_sites_count: 0 or 1
-- - unassigned_sites_count: <= 2 (unassigned sites will be safely associated)
-- - foreign_sites_count: MUST be 0
-- - foreign_scans_count: MUST be 0
-- - mandatory_reference_scan_found: MUST be 1
