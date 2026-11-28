-- ==============================================================================
-- RAAWI X — STAGING DATABASE POST-PROVISIONING VERIFICATION SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_VERIFY.sql
-- Mission: RAAWI-05.10-C1.3 (Final Execution Readiness Corrections)
-- Mode: READ-ONLY Verification Suite
-- Target Environment: Staging PostgreSQL (test-api.unifinitylab.com)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Entity Verification: Verify DEMO-LAB Identity & Aggregates
-- ------------------------------------------------------------------------------
SELECT 
    "id" AS entity_id,
    "code",
    "nameEn",
    "nameAr",
    "type",
    "status",
    ("status" IN ('active', 'onboarding')) AS status_valid,
    (SELECT COUNT(*) FROM "Property" WHERE "entityId" = e."id") AS properties_count,
    (SELECT COUNT(*) FROM "Site" WHERE "entityId" = e."id") AS sites_count,
    (SELECT COUNT(*) FROM "Scan" WHERE "entityId" = e."id") AS scans_count
FROM "Entity" e
WHERE "code" = 'DEMO-LAB';

-- Expected Output:
-- | entity_id      | code     | nameEn                  | nameAr                         | type    | status              | status_valid | properties_count | sites_count | scans_count |
-- |----------------|----------|-------------------------|--------------------------------|---------|---------------------|--------------|------------------|-------------|-------------|
-- | <dynamic-uuid> | DEMO-LAB | Accessibility Demo Lab  | مختبر إمكانية الوصول التجريبي   | private | active / onboarding | true         | 2                | 2           | 1           |


-- ------------------------------------------------------------------------------
-- 2. Property Verification: Verify Both Demo Properties
-- ------------------------------------------------------------------------------
SELECT 
    p."id" AS property_id,
    p."domain",
    p."displayNameEn",
    p."displayNameAr",
    p."isPrimary",
    e."code" AS entity_code,
    (p."entityId" = e."id") AS correctly_linked
FROM "Property" p
JOIN "Entity" e ON p."entityId" = e."id"
WHERE e."code" = 'DEMO-LAB'
ORDER BY p."isPrimary" DESC;

-- Expected Output:
-- | property_id     | domain                    | displayNameEn     | displayNameAr          | isPrimary | entity_code | correctly_linked |
-- |-----------------|---------------------------|-------------------|------------------------|-----------|-------------|------------------|
-- | <bad-prop-uuid> | bad-demo.unifinitylab.com | Bad DOM Demo Lab  | صفحة ب - مختبر العيوب   | true      | DEMO-LAB    | true             |
-- | <good-prop-uuid>| good-demo.unifinitylab.com| Good DOM Baseline | صفحة أ - الأساس المعياري| false     | DEMO-LAB    | true             |


-- ------------------------------------------------------------------------------
-- 3. Site Verification: Verify Site Ownership & Property Association
-- ------------------------------------------------------------------------------
SELECT 
    s."id" AS site_id,
    s."domain" AS site_domain,
    p."domain" AS property_domain,
    e."code" AS entity_code,
    (s."propertyId" = p."id") AS property_link_valid,
    (s."entityId" = e."id") AS entity_link_valid,
    (SELECT COUNT(*) FROM "PageVersion" WHERE "siteId" = s."id") AS page_versions_count
FROM "Site" s
JOIN "Property" p ON s."propertyId" = p."id"
JOIN "Entity" e ON s."entityId" = e."id"
WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
ORDER BY s."domain";

-- Expected Output:
-- | site_id                              | site_domain               | property_domain           | entity_code | property_link_valid | entity_link_valid | page_versions_count |
-- |--------------------------------------|---------------------------|---------------------------|-------------|---------------------|-------------------|---------------------|
-- | ccecd810-2174-4945-9203-8b7853c8a873 | bad-demo.unifinitylab.com  | bad-demo.unifinitylab.com  | DEMO-LAB    | true                | true              | >= 1                |
-- | <good-site-uuid>                     | good-demo.unifinitylab.com | good-demo.unifinitylab.com | DEMO-LAB    | true                | true              | >= 0                |


-- ------------------------------------------------------------------------------
-- 4. Reference Scan Verification: Verify Association to DEMO-LAB & Bad DOM
-- ------------------------------------------------------------------------------
SELECT 
    sc."scanId",
    sc."seedUrl",
    sc."hostname",
    sc."status",
    sc."completedAt",
    p."domain" AS property_domain,
    p."isPrimary" AS is_primary_property,
    e."code" AS entity_code,
    (sc."propertyId" = p."id") AS scan_property_valid,
    (sc."entityId" = e."id") AS scan_entity_valid
FROM "Scan" sc
JOIN "Property" p ON sc."propertyId" = p."id"
JOIN "Entity" e ON sc."entityId" = e."id"
WHERE sc."scanId" = 'scan_1795871303051_5etxpmd';

-- Expected Output:
-- | scanId                      | seedUrl                            | hostname                  | status    | property_domain           | is_primary_property | entity_code | scan_property_valid | scan_entity_valid |
-- |-----------------------------|------------------------------------|---------------------------|-----------|---------------------------|---------------------|-------------|---------------------|-------------------|
-- | scan_1795871303051_5etxpmd  | https://bad-demo.unifinitylab.com/ | bad-demo.unifinitylab.com | completed | bad-demo.unifinitylab.com | true                | DEMO-LAB    | true                | true              |


-- ------------------------------------------------------------------------------
-- 5. AssistiveMap Artifact Integrity: Prove Maps and Overrides are Intact
-- ------------------------------------------------------------------------------
SELECT 
    pv."canonicalUrl",
    pv."scanId",
    am."json"->'labelOverrides'->'#bad-name-input'->>'label' AS name_input_label,
    am."json"->'labelOverrides'->'#bad-email-input'->>'label' AS email_input_label,
    am."json"->'labelOverrides'->'#bad-program-select'->>'label' AS program_select_label,
    am."json"->'labelOverrides'->'#bad-consent'->>'label' AS consent_label,
    am."json"->'imageDescriptions'->'#fix-hero-img'->>'alt' IS NOT NULL AS has_hero_image_alt,
    am."confidenceSummary" AS confidence_summary
FROM "PageVersion" pv
JOIN "AssistiveMap" am ON am."pageVersionId" = pv."id"
WHERE pv."scanId" = 'scan_1795871303051_5etxpmd'
LIMIT 1;

-- Expected Output:
-- | canonicalUrl                     | scanId                     | name_input_label | email_input_label | program_select_label   | consent_label                                        | has_hero_image_alt |
-- |----------------------------------|----------------------------|------------------|-------------------|------------------------|------------------------------------------------------|--------------------|
-- | https://bad-demo.unifinitylab.com/ | scan_1795871303051_5etxpmd | Full Legal Name  | Email Address     | Select Service Program | I confirm that the information provided is accurate. | true               |


-- ------------------------------------------------------------------------------
-- 6. Negative Anomaly Verification Suite (Null-Safe Conflict Auditing)
-- ------------------------------------------------------------------------------
SELECT 
    -- 1. Entities: More than 1 DEMO-LAB entity is an anomaly
    GREATEST((SELECT COUNT(*) FROM "Entity" WHERE "code" = 'DEMO-LAB') - 1, 0) AS duplicate_entities,
    
    -- 2. Properties: More than 1 property per domain is an anomaly
    GREATEST((SELECT COUNT(*) FROM "Property" WHERE "domain" = 'bad-demo.unifinitylab.com') - 1, 0) AS duplicate_bad_properties,
    GREATEST((SELECT COUNT(*) FROM "Property" WHERE "domain" = 'good-demo.unifinitylab.com') - 1, 0) AS duplicate_good_properties,
    
    -- 3. Properties: Any property for demo domains with entityId IS NULL (unassigned anomaly)
    (SELECT COUNT(*) FROM "Property" 
     WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') 
       AND "entityId" IS NULL) AS unassigned_properties,
    
    -- 4. Properties: Any property belonging to a non-DEMO-LAB entity (foreign ownership anomaly)
    (SELECT COUNT(*) FROM "Property" p
     LEFT JOIN "Entity" e ON p."entityId" = e."id"
     WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
       AND p."entityId" IS NOT NULL
       AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) AS foreign_owned_properties,
       
    -- 5. Sites: More than 1 site per domain is an anomaly
    GREATEST((SELECT COUNT(*) FROM "Site" WHERE "domain" = 'bad-demo.unifinitylab.com') - 1, 0) AS duplicate_bad_sites,
    GREATEST((SELECT COUNT(*) FROM "Site" WHERE "domain" = 'good-demo.unifinitylab.com') - 1, 0) AS duplicate_good_sites,
    
    -- 6. Sites: Any demo site with unassigned entityId or propertyId
    (SELECT COUNT(*) FROM "Site" 
     WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') 
       AND ("entityId" IS NULL OR "propertyId" IS NULL)) AS unassigned_sites,
       
    -- 7. Sites: Any demo site associated with a foreign entity or mismatched property
    (SELECT COUNT(*) FROM "Site" s
     LEFT JOIN "Entity" e ON s."entityId" = e."id"
     LEFT JOIN "Property" p ON s."propertyId" = p."id"
     WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
       AND (e."code" IS DISTINCT FROM 'DEMO-LAB' OR p."domain" IS DISTINCT FROM s."domain")) AS foreign_or_mismatched_sites,
       
    -- 8. Scan: Reference scan missing anomaly (must be 0)
    CASE WHEN (SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd') = 1 THEN 0 ELSE 1 END AS missing_reference_scan,
    
    -- 9. Scan: Reference scan incorrectly associated
    (SELECT COUNT(*) FROM "Scan" sc
     LEFT JOIN "Entity" e ON sc."entityId" = e."id"
     LEFT JOIN "Property" p ON sc."propertyId" = p."id"
     WHERE sc."scanId" = 'scan_1795871303051_5etxpmd'
       AND (e."code" IS DISTINCT FROM 'DEMO-LAB' OR p."domain" IS DISTINCT FROM 'bad-demo.unifinitylab.com')) AS scan_link_anomalies,
       
    -- 10. Scans: Any scan for demo hostnames associated with a foreign entity or property
    (SELECT COUNT(*) FROM "Scan" sc
     LEFT JOIN "Entity" e ON sc."entityId" = e."id"
     LEFT JOIN "Property" p ON sc."propertyId" = p."id"
     WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
       AND (
           (sc."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) OR
           (sc."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> sc."hostname"))
       )) AS foreign_demo_domain_scans;

-- Expected Output: Every single anomaly count MUST be 0
-- | duplicate_entities | duplicate_bad_properties | duplicate_good_properties | unassigned_properties | foreign_owned_properties | duplicate_bad_sites | duplicate_good_sites | unassigned_sites | foreign_or_mismatched_sites | missing_reference_scan | scan_link_anomalies | foreign_demo_domain_scans |
-- |--------------------|--------------------------|---------------------------|-----------------------|--------------------------|---------------------|----------------------|------------------|-----------------------------|------------------------|---------------------|---------------------------|
-- | 0                  | 0                        | 0                         | 0                     | 0                        | 0                   | 0                    | 0                | 0                           | 0                      | 0                   | 0                         |
