-- ==============================================================================
-- RAAWI X — STAGING FOREIGN OWNERSHIP FORENSIC DIAGNOSTICS
-- Script: RAAWI_FOREIGN_OWNERSHIP_DIAGNOSTICS.sql
-- Mission: RAAWI-05.10-C1.4 (Staging Foreign Ownership Forensic Investigation)
-- Mode: STRICTLY READ-ONLY (SELECT queries only, zero DDL/DML, zero locks)
-- Target Database: raawi_x_phase2_test (PostgreSQL Staging)
-- Description: Diagnostic queries for the authorized Product Owner to inspect
--              entity RAAWI-4KCPUS, demo properties, sites, scans, association
--              chains, and full dependency footprints without mutating data.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Deep Inspection of Target Entity 'RAAWI-4KCPUS'
-- ------------------------------------------------------------------------------
-- Purpose: Inspect full profile, names, type, status, and creation context of
--          the entity holding the demo resources.
SELECT 
    e."id" AS entity_id,
    e."code" AS entity_code,
    e."nameEn" AS name_en,
    e."nameAr" AS name_ar,
    e."type" AS entity_type,
    e."sector",
    e."status",
    e."notes",
    e."logoPath",
    e."createdAt" AS created_at,
    e."updatedAt" AS updated_at,
    (SELECT COUNT(*) FROM "Property" p WHERE p."entityId" = e."id") AS property_count,
    (SELECT COUNT(*) FROM "Scan" sc WHERE sc."entityId" = e."id") AS scan_count,
    (SELECT COUNT(*) FROM "EntityContact" ec WHERE ec."entityId" = e."id") AS contact_count
FROM "Entity" e
WHERE e."code" = 'RAAWI-4KCPUS';

-- ------------------------------------------------------------------------------
-- 2. Global Entity Roster in Target Database
-- ------------------------------------------------------------------------------
-- Purpose: Determine all existing tenants in staging to establish whether
--          RAAWI-4KCPUS is an isolated demo tenant or co-exists with others.
SELECT 
    e."id" AS entity_id,
    e."code" AS entity_code,
    e."nameEn" AS name_en,
    e."nameAr" AS name_ar,
    e."type" AS entity_type,
    e."status",
    e."createdAt" AS created_at,
    (SELECT COUNT(*) FROM "Property" p WHERE p."entityId" = e."id") AS properties,
    (SELECT COUNT(*) FROM "Scan" sc WHERE sc."entityId" = e."id") AS scans
FROM "Entity" e
ORDER BY e."createdAt" ASC;

-- ------------------------------------------------------------------------------
-- 3. Detailed Property Inspection for Both Demo Domains
-- ------------------------------------------------------------------------------
-- Purpose: Inspect Property record IDs, primary flags, and entity relationships
--          for both bad-demo and good-demo domains.
SELECT 
    p."id" AS property_id,
    p."domain",
    p."displayNameEn" AS display_name_en,
    p."displayNameAr" AS display_name_ar,
    p."isPrimary" AS is_primary,
    p."entityId" AS property_entity_id,
    e."code" AS owning_entity_code,
    e."nameEn" AS owning_entity_name,
    e."type" AS owning_entity_type,
    e."status" AS owning_entity_status,
    p."createdAt" AS property_created_at,
    p."updatedAt" AS property_updated_at
FROM "Property" p
LEFT JOIN "Entity" e ON p."entityId" = e."id"
WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY p."domain";

-- ------------------------------------------------------------------------------
-- 4. Dedicated Site Record Inspection & Cross-Model Integrity
-- ------------------------------------------------------------------------------
-- Purpose: Inspect Site records for both domains, checking for denormalized
--          entityId vs joined property.entityId consistency.
SELECT 
    s."id" AS site_id,
    s."domain" AS site_domain,
    s."propertyId" AS site_property_id,
    p."domain" AS property_domain,
    s."entityId" AS site_entity_id,
    se."code" AS site_entity_code,
    pe."code" AS property_entity_code,
    CASE 
        WHEN s."entityId" IS NULL AND s."propertyId" IS NULL THEN 'COMPLETELY_UNASSIGNED'
        WHEN s."entityId" = p."entityId" AND se."code" = 'RAAWI-4KCPUS' THEN 'OWNED_BY_RAAWI_4KCPUS'
        WHEN s."entityId" = p."entityId" AND se."code" = 'DEMO-LAB' THEN 'OWNED_BY_DEMO_LAB'
        WHEN s."entityId" <> p."entityId" THEN 'INTERNAL_SITE_PROPERTY_ENTITY_MISMATCH'
        ELSE 'OTHER_STATE'
    END AS relationship_status,
    s."createdAt" AS site_created_at,
    s."updatedAt" AS site_updated_at
FROM "Site" s
LEFT JOIN "Property" p ON s."propertyId" = p."id"
LEFT JOIN "Entity" se ON s."entityId" = se."id"
LEFT JOIN "Entity" pe ON p."entityId" = pe."id"
WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY s."domain";

-- ------------------------------------------------------------------------------
-- 5. Full Inventory of All Scans for Demo Hostnames
-- ------------------------------------------------------------------------------
-- Purpose: Identify the exact 2 scans reported as foreign by preflight Gate 6,
--          including scanIds, completion times, and direct foreign keys.
SELECT 
    sc."id" AS scan_uuid,
    sc."scanId" AS scan_identifier,
    sc."hostname",
    sc."seedUrl" AS seed_url,
    sc."status",
    sc."auditMode" AS audit_mode,
    sc."startedAt" AS started_at,
    sc."completedAt" AS completed_at,
    sc."scoreA" AS score_a,
    sc."scoreAA" AS score_aa,
    sc."entityId" AS scan_entity_id,
    se."code" AS scan_entity_code,
    sc."propertyId" AS scan_property_id,
    p."domain" AS scan_property_domain,
    pe."code" AS property_entity_code
FROM "Scan" sc
LEFT JOIN "Entity" se ON sc."entityId" = se."id"
LEFT JOIN "Property" p ON sc."propertyId" = p."id"
LEFT JOIN "Entity" pe ON p."entityId" = pe."id"
WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY sc."startedAt" DESC;

-- ------------------------------------------------------------------------------
-- 6. Complete Association Chains (Scan -> Site -> Property -> Entity)
-- ------------------------------------------------------------------------------
-- Purpose: Explicitly verify whether scan associations, site associations,
--          and property associations resolve to the same underlying entity.
SELECT 
    sc."scanId" AS scan_id,
    sc."hostname" AS scan_hostname,
    s."id" AS site_id,
    p."id" AS property_id,
    p."domain" AS property_domain,
    e."id" AS entity_id,
    e."code" AS entity_code,
    e."nameEn" AS entity_name,
    CASE 
        WHEN sc."entityId" = e."id" 
         AND sc."propertyId" = p."id" 
         AND s."entityId" = e."id" 
         AND s."propertyId" = p."id" THEN 'PERFECTLY_COHERENT_CHAIN'
        ELSE 'DIVERGENT_CHAIN'
    END AS chain_integrity
FROM "Scan" sc
LEFT JOIN "Site" s ON s."domain" = sc."hostname"
LEFT JOIN "Property" p ON sc."propertyId" = p."id"
LEFT JOIN "Entity" e ON sc."entityId" = e."id"
WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY sc."startedAt" DESC;

-- ------------------------------------------------------------------------------
-- 7. Full Dependency Footprint for Entity 'RAAWI-4KCPUS'
-- ------------------------------------------------------------------------------
-- Purpose: Check what else in the application database depends on RAAWI-4KCPUS.
--          If all counts outside the demo domains are 0, this proves RAAWI-4KCPUS
--          was solely created for the demonstration environment.
SELECT 
    'Contacts' AS model_name, COUNT(*)::TEXT AS record_count 
    FROM "EntityContact" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
UNION ALL
SELECT 
    'Properties (Total)', COUNT(*)::TEXT 
    FROM "Property" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
UNION ALL
SELECT 
    'Properties (Non-Demo)', COUNT(*)::TEXT 
    FROM "Property" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
      AND "domain" NOT IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
UNION ALL
SELECT 
    'Journeys', COUNT(*)::TEXT 
    FROM "Journey" WHERE "propertyId" IN (
        SELECT "id" FROM "Property" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
    )
UNION ALL
SELECT 
    'ScanAuthProfiles', COUNT(*)::TEXT 
    FROM "ScanAuthProfile" WHERE "propertyId" IN (
        SELECT "id" FROM "Property" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
    )
UNION ALL
SELECT 
    'Scans (Total)', COUNT(*)::TEXT 
    FROM "Scan" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
UNION ALL
SELECT 
    'Scans (Non-Demo)', COUNT(*)::TEXT 
    FROM "Scan" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
      AND "hostname" NOT IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
UNION ALL
SELECT 
    'Sites Linked', COUNT(*)::TEXT 
    FROM "Site" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
UNION ALL
SELECT 
    'Findings Linked', COUNT(*)::TEXT 
    FROM "Finding" WHERE "scanId" IN (
        SELECT "id" FROM "Scan" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
    )
UNION ALL
SELECT 
    'VisionFindings Linked', COUNT(*)::TEXT 
    FROM "VisionFinding" WHERE "scanId" IN (
        SELECT "id" FROM "Scan" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
    )
UNION ALL
SELECT 
    'WidgetEvents (Site-Level)', COUNT(*)::TEXT 
    FROM "WidgetEvent" WHERE "siteId" IN (
        SELECT "id" FROM "Site" WHERE "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'RAAWI-4KCPUS')
    );

-- ------------------------------------------------------------------------------
-- 8. Reference Scan AssistiveMap & Remediation Payload Integrity
-- ------------------------------------------------------------------------------
-- Purpose: Inspect AssistiveMap payload for scan_1795871303051_5etxpmd to confirm
--          remediation models are healthy and intact under RAAWI-4KCPUS.
SELECT 
    pv."id" AS page_version_id,
    pv."canonicalUrl" AS canonical_url,
    pv."scanId" AS scan_id,
    pv."generatedAt" AS generated_at,
    am."id" AS assistive_map_id,
    am."createdAt" AS map_created_at,
    to_jsonb(am."json"->'labelOverrides') AS label_overrides_preview,
    to_jsonb(am."json"->'imageDescriptions') AS image_descriptions_preview
FROM "PageVersion" pv
JOIN "AssistiveMap" am ON am."pageVersionId" = pv."id"
WHERE pv."scanId" = 'scan_1795871303051_5etxpmd'
ORDER BY pv."generatedAt" DESC
LIMIT 1;
