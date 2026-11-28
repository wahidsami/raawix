-- ==============================================================================
-- RAAWI X — STAGING DATABASE ENTITY & PROPERTY PROVISIONING SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_PROVISION.sql
-- Mission: RAAWI-05.10-C1
-- Execution: Transaction-safe, idempotent, conflict-checked
-- Target Environment: Staging PostgreSQL (test-api.unifinitylab.com)
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_entity_id UUID;
    v_bad_property_id UUID;
    v_good_property_id UUID;
    v_bad_site_id UUID;
    v_good_site_id UUID;
    v_scan_uuid UUID;
    v_conflict_entity_id UUID;
    v_conflict_code TEXT;
    v_entity_created BOOLEAN := false;
    v_bad_prop_created BOOLEAN := false;
    v_good_prop_created BOOLEAN := false;
    v_bad_site_updated BOOLEAN := false;
    v_good_site_updated BOOLEAN := false;
    v_scan_updated BOOLEAN := false;
    v_check_count INTEGER;
BEGIN
    RAISE NOTICE '------------------------------------------------------------';
    RAISE NOTICE 'Starting safe provisioning for DEMO-LAB in staging database';
    RAISE NOTICE '------------------------------------------------------------';

    -- ==========================================================================
    -- 1. Resolve or Create Entity 'DEMO-LAB'
    -- ==========================================================================
    SELECT "id" INTO v_entity_id
    FROM "Entity"
    WHERE "code" = 'DEMO-LAB';

    IF v_entity_id IS NOT NULL THEN
        RAISE NOTICE '[1/5] Reusing existing Entity DEMO-LAB (id: %)', v_entity_id;
        
        -- Ensure active status and descriptive names
        UPDATE "Entity"
        SET "nameEn" = 'Accessibility Demo Lab',
            "nameAr" = 'مختبر إمكانية الوصول التجريبي',
            "type"   = 'private',
            "status" = 'active',
            "updatedAt" = NOW()
        WHERE "id" = v_entity_id;
    ELSE
        INSERT INTO "Entity" (
            "id",
            "code",
            "nameEn",
            "nameAr",
            "type",
            "sector",
            "status",
            "notes",
            "createdAt",
            "updatedAt"
        ) VALUES (
            gen_random_uuid(),
            'DEMO-LAB',
            'Accessibility Demo Lab',
            'مختبر إمكانية الوصول التجريبي',
            'private',
            'Accessibility Technology Lab',
            'active',
            'Dedicated staging demo environment for Bad DOM and Good DOM live verification',
            NOW(),
            NOW()
        )
        RETURNING "id" INTO v_entity_id;

        v_entity_created := true;
        RAISE NOTICE '[1/5] Created new Entity DEMO-LAB (id: %)', v_entity_id;
    END IF;

    -- ==========================================================================
    -- 2. Domain Ownership Conflict Checks
    -- ==========================================================================
    -- Check if bad-demo is registered under another entity
    SELECT p."entityId", e."code" INTO v_conflict_entity_id, v_conflict_code
    FROM "Property" p
    JOIN "Entity" e ON p."entityId" = e."id"
    WHERE p."domain" = 'bad-demo.unifinitylab.com'
      AND p."entityId" <> v_entity_id
    LIMIT 1;

    IF v_conflict_entity_id IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT: bad-demo.unifinitylab.com is already registered to a different entity (code: %, id: %)',
            v_conflict_code, v_conflict_entity_id;
    END IF;

    -- Check if good-demo is registered under another entity
    SELECT p."entityId", e."code" INTO v_conflict_entity_id, v_conflict_code
    FROM "Property" p
    JOIN "Entity" e ON p."entityId" = e."id"
    WHERE p."domain" = 'good-demo.unifinitylab.com'
      AND p."entityId" <> v_entity_id
    LIMIT 1;

    IF v_conflict_entity_id IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT: good-demo.unifinitylab.com is already registered to a different entity (code: %, id: %)',
            v_conflict_code, v_conflict_entity_id;
    END IF;

    -- ==========================================================================
    -- 3. Resolve or Create Properties
    -- ==========================================================================
    -- Property 1: Bad DOM
    SELECT "id" INTO v_bad_property_id
    FROM "Property"
    WHERE "entityId" = v_entity_id
      AND "domain" = 'bad-demo.unifinitylab.com';

    IF v_bad_property_id IS NOT NULL THEN
        RAISE NOTICE '[2/5] Reusing existing Bad DOM Property (id: %)', v_bad_property_id;
        UPDATE "Property"
        SET "displayNameEn" = 'Bad DOM Demo Lab',
            "displayNameAr" = 'صفحة ب - مختبر العيوب',
            "isPrimary"     = true,
            "updatedAt"     = NOW()
        WHERE "id" = v_bad_property_id;
    ELSE
        INSERT INTO "Property" (
            "id",
            "entityId",
            "domain",
            "displayNameEn",
            "displayNameAr",
            "isPrimary",
            "createdAt",
            "updatedAt"
        ) VALUES (
            gen_random_uuid(),
            v_entity_id,
            'bad-demo.unifinitylab.com',
            'Bad DOM Demo Lab',
            'صفحة ب - مختبر العيوب',
            true,
            NOW(),
            NOW()
        )
        RETURNING "id" INTO v_bad_property_id;

        v_bad_prop_created := true;
        RAISE NOTICE '[2/5] Created new Bad DOM Property (id: %)', v_bad_property_id;
    END IF;

    -- Property 2: Good DOM
    SELECT "id" INTO v_good_property_id
    FROM "Property"
    WHERE "entityId" = v_entity_id
      AND "domain" = 'good-demo.unifinitylab.com';

    IF v_good_property_id IS NOT NULL THEN
        RAISE NOTICE '[3/5] Reusing existing Good DOM Property (id: %)', v_good_property_id;
        UPDATE "Property"
        SET "displayNameEn" = 'Good DOM Baseline',
            "displayNameAr" = 'صفحة أ - الأساس المعياري',
            "isPrimary"     = false,
            "updatedAt"     = NOW()
        WHERE "id" = v_good_property_id;
    ELSE
        INSERT INTO "Property" (
            "id",
            "entityId",
            "domain",
            "displayNameEn",
            "displayNameAr",
            "isPrimary",
            "createdAt",
            "updatedAt"
        ) VALUES (
            gen_random_uuid(),
            v_entity_id,
            'good-demo.unifinitylab.com',
            'Good DOM Baseline',
            'صفحة أ - الأساس المعياري',
            false,
            NOW(),
            NOW()
        )
        RETURNING "id" INTO v_good_property_id;

        v_good_prop_created := true;
        RAISE NOTICE '[3/5] Created new Good DOM Property (id: %)', v_good_property_id;
    END IF;

    -- ==========================================================================
    -- 4. Associate Existing Site Records
    -- ==========================================================================
    -- Site 1: Bad DOM ('bad-demo.unifinitylab.com')
    SELECT "id" INTO v_bad_site_id
    FROM "Site"
    WHERE "domain" = 'bad-demo.unifinitylab.com';

    IF v_bad_site_id IS NOT NULL THEN
        -- Verify no conflicting tenant assignment on this site
        SELECT "entityId" INTO v_conflict_entity_id
        FROM "Site"
        WHERE "id" = v_bad_site_id
          AND "entityId" IS NOT NULL
          AND "entityId" <> v_entity_id;

        IF v_conflict_entity_id IS NOT NULL THEN
            RAISE EXCEPTION 'ABORT: Site bad-demo.unifinitylab.com is already linked to another entity (id: %)',
                v_conflict_entity_id;
        END IF;

        UPDATE "Site"
        SET "propertyId" = v_bad_property_id,
            "entityId"   = v_entity_id,
            "updatedAt"  = NOW()
        WHERE "id" = v_bad_site_id;

        v_bad_site_updated := true;
        RAISE NOTICE '[4/5] Associated existing Bad DOM Site (id: %) to Entity & Property', v_bad_site_id;
    ELSE
        INSERT INTO "Site" (
            "id",
            "domain",
            "propertyId",
            "entityId",
            "createdAt",
            "updatedAt"
        ) VALUES (
            gen_random_uuid(),
            'bad-demo.unifinitylab.com',
            v_bad_property_id,
            v_entity_id,
            NOW(),
            NOW()
        )
        RETURNING "id" INTO v_bad_site_id;
        RAISE NOTICE '[4/5] Created and associated new Bad DOM Site (id: %)', v_bad_site_id;
    END IF;

    -- Site 2: Good DOM ('good-demo.unifinitylab.com')
    SELECT "id" INTO v_good_site_id
    FROM "Site"
    WHERE "domain" = 'good-demo.unifinitylab.com';

    IF v_good_site_id IS NOT NULL THEN
        SELECT "entityId" INTO v_conflict_entity_id
        FROM "Site"
        WHERE "id" = v_good_site_id
          AND "entityId" IS NOT NULL
          AND "entityId" <> v_entity_id;

        IF v_conflict_entity_id IS NOT NULL THEN
            RAISE EXCEPTION 'ABORT: Site good-demo.unifinitylab.com is already linked to another entity (id: %)',
                v_conflict_entity_id;
        END IF;

        UPDATE "Site"
        SET "propertyId" = v_good_property_id,
            "entityId"   = v_entity_id,
            "updatedAt"  = NOW()
        WHERE "id" = v_good_site_id;

        v_good_site_updated := true;
        RAISE NOTICE '[4/5] Associated existing Good DOM Site (id: %) to Entity & Property', v_good_site_id;
    ELSE
        INSERT INTO "Site" (
            "id",
            "domain",
            "propertyId",
            "entityId",
            "createdAt",
            "updatedAt"
        ) VALUES (
            gen_random_uuid(),
            'good-demo.unifinitylab.com',
            v_good_property_id,
            v_entity_id,
            NOW(),
            NOW()
        )
        RETURNING "id" INTO v_good_site_id;
        RAISE NOTICE '[4/5] Created and associated new Good DOM Site (id: %)', v_good_site_id;
    END IF;

    -- ==========================================================================
    -- 5. Associate Reference Scan 'scan_1795871303051_5etxpmd'
    -- ==========================================================================
    SELECT "id", "entityId" INTO v_scan_uuid, v_conflict_entity_id
    FROM "Scan"
    WHERE "scanId" = 'scan_1795871303051_5etxpmd';

    IF v_scan_uuid IS NULL THEN
        RAISE EXCEPTION 'ABORT: Reference scan scan_1795871303051_5etxpmd does not exist in database';
    END IF;

    IF v_conflict_entity_id IS NOT NULL AND v_conflict_entity_id <> v_entity_id THEN
        RAISE EXCEPTION 'ABORT: Scan scan_1795871303051_5etxpmd is already assigned to a different entity (id: %)',
            v_conflict_entity_id;
    END IF;

    UPDATE "Scan"
    SET "entityId"   = v_entity_id,
        "propertyId" = v_bad_property_id,
        "updatedAt"  = NOW()
    WHERE "id" = v_scan_uuid;

    v_scan_updated := true;
    RAISE NOTICE '[5/5] Associated reference scan scan_1795871303051_5etxpmd (uuid: %) to DEMO-LAB', v_scan_uuid;

    -- ==========================================================================
    -- 6. Integrity Assertion Checks Before Commit
    -- ==========================================================================
    -- Exactly 1 Entity with code 'DEMO-LAB'
    SELECT COUNT(*) INTO v_check_count FROM "Entity" WHERE "code" = 'DEMO-LAB';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'ASSERTION FAILED: Expected 1 Entity DEMO-LAB, found %', v_check_count;
    END IF;

    -- Exactly 2 Properties under DEMO-LAB
    SELECT COUNT(*) INTO v_check_count FROM "Property" WHERE "entityId" = v_entity_id;
    IF v_check_count <> 2 THEN
        RAISE EXCEPTION 'ASSERTION FAILED: Expected 2 Properties under DEMO-LAB, found %', v_check_count;
    END IF;

    -- Exactly 2 Sites linked to DEMO-LAB
    SELECT COUNT(*) INTO v_check_count FROM "Site" WHERE "entityId" = v_entity_id;
    IF v_check_count <> 2 THEN
        RAISE EXCEPTION 'ASSERTION FAILED: Expected 2 Sites linked to DEMO-LAB, found %', v_check_count;
    END IF;

    -- Reference scan correctly assigned
    SELECT COUNT(*) INTO v_check_count
    FROM "Scan"
    WHERE "scanId" = 'scan_1795871303051_5etxpmd'
      AND "entityId" = v_entity_id
      AND "propertyId" = v_bad_property_id;

    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'ASSERTION FAILED: Reference scan is not linked to DEMO-LAB and Bad DOM Property';
    END IF;

    RAISE NOTICE '------------------------------------------------------------';
    RAISE NOTICE 'All integrity checks passed successfully! Ready to commit.';
    RAISE NOTICE '------------------------------------------------------------';
END $$;

COMMIT;
