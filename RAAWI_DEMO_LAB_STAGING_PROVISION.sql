-- ==============================================================================
-- RAAWI X — STAGING DATABASE ENTITY & PROPERTY PROVISIONING SCRIPT
-- Script: RAAWI_DEMO_LAB_STAGING_PROVISION.sql
-- Mission: RAAWI-05.10-C1.3.1 (Final Scan Ownership Guard)
-- Execution: Transaction-safe, idempotent, strict conflict checks, zero data loss
-- Target Environment: Staging PostgreSQL (test-api.unifinitylab.com)
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    -- Entity variables
    v_entity_id UUID;
    v_entity_type TEXT;
    v_entity_name TEXT;
    v_entity_status TEXT;
    
    -- Property variables
    v_bad_property_id UUID;
    v_good_property_id UUID;
    v_prop_count INTEGER;
    v_existing_prop_id UUID;
    v_existing_prop_entity_id UUID;
    
    -- Site variables
    v_bad_site_id UUID;
    v_good_site_id UUID;
    v_site_count INTEGER;
    v_existing_site_id UUID;
    v_existing_site_entity_id UUID;
    v_existing_site_prop_id UUID;
    
    -- Scan variables
    v_scan_count INTEGER;
    v_scan_uuid UUID;
    v_scan_hostname TEXT;
    v_scan_seed_url TEXT;
    v_scan_status TEXT;
    v_scan_prop_id UUID;
    v_scan_entity_id UUID;
    
    -- Invariant assertion variables
    v_check_count INTEGER;
BEGIN
    RAISE NOTICE '============================================================';
    RAISE NOTICE 'Starting safe provisioning for DEMO-LAB in staging database';
    RAISE NOTICE 'Mission: RAAWI-05.10-C1.3.1';
    RAISE NOTICE '============================================================';

    -- ==========================================================================
    -- 1. Resolve or Create Entity 'DEMO-LAB' (Null-Safe Validation)
    -- ==========================================================================
    SELECT "id", "type", "nameEn", "status"
    INTO v_entity_id, v_entity_type, v_entity_name, v_entity_status
    FROM "Entity"
    WHERE "code" = 'DEMO-LAB';

    IF v_entity_id IS NOT NULL THEN
        -- Entity exists: Validate identity and configuration null-safely
        IF v_entity_type IS DISTINCT FROM 'private' THEN
            RAISE EXCEPTION 'ABORT [Entity Security]: Existing Entity DEMO-LAB has unexpected type "%" (expected "private"). Do not repurpose existing entities.',
                v_entity_type;
        END IF;

        IF v_entity_name IS DISTINCT FROM 'Accessibility Demo Lab' THEN
            RAISE EXCEPTION 'ABORT [Entity Security]: Existing Entity DEMO-LAB has unexpected nameEn "%" (expected "Accessibility Demo Lab"). Manual review required.',
                v_entity_name;
        END IF;

        -- Reconcile: Accept both 'active' and 'onboarding' without mutating pre-existing configuration
        IF v_entity_status IS DISTINCT FROM 'active' AND v_entity_status IS DISTINCT FROM 'onboarding' THEN
            RAISE EXCEPTION 'ABORT [Entity Security]: Existing Entity DEMO-LAB is in unexpected status "%" (expected "active" or "onboarding").',
                v_entity_status;
        END IF;

        RAISE NOTICE '[1/5] Reusing verified existing Entity DEMO-LAB (id: %, status: %)', v_entity_id, v_entity_status;
    ELSE
        -- Ensure no entity exists with demo names under a different code
        IF EXISTS (
            SELECT 1 FROM "Entity" 
            WHERE "nameEn" = 'Accessibility Demo Lab' 
               OR "nameAr" = 'مختبر إمكانية الوصول التجريبي'
        ) THEN
            RAISE EXCEPTION 'ABORT [Entity Security]: An Entity with demo lab names already exists under a different code. Manual investigation required.';
        END IF;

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

        RAISE NOTICE '[1/5] Created new Entity DEMO-LAB (id: %)', v_entity_id;
    END IF;

    -- ==========================================================================
    -- 2. Resolve or Create Bad DOM Property (Null-Safe Ownership Validation)
    -- ==========================================================================
    SELECT COUNT(*) INTO v_prop_count
    FROM "Property"
    WHERE "domain" = 'bad-demo.unifinitylab.com';

    IF v_prop_count > 1 THEN
        RAISE EXCEPTION 'ABORT [Property Security]: Ambiguous/duplicate properties found for bad-demo.unifinitylab.com (count: %).', v_prop_count;
    ELSIF v_prop_count = 1 THEN
        SELECT "id", "entityId"
        INTO v_existing_prop_id, v_existing_prop_entity_id
        FROM "Property"
        WHERE "domain" = 'bad-demo.unifinitylab.com';

        IF v_existing_prop_entity_id IS NULL THEN
            RAISE EXCEPTION 'ABORT [Property Security]: Property for bad-demo.unifinitylab.com exists with unassigned NULL entityId. Never claim unassigned properties silently.';
        ELSIF v_existing_prop_entity_id IS DISTINCT FROM v_entity_id THEN
            RAISE EXCEPTION 'ABORT [Property Security]: Property for bad-demo.unifinitylab.com belongs to another entity (entityId: %).', v_existing_prop_entity_id;
        END IF;

        v_bad_property_id := v_existing_prop_id;
        RAISE NOTICE '[2/5] Reusing verified existing Bad DOM Property (id: %)', v_bad_property_id;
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

        RAISE NOTICE '[2/5] Created new Bad DOM Property (id: %)', v_bad_property_id;
    END IF;

    -- ==========================================================================
    -- 3. Resolve or Create Good DOM Property (Null-Safe Ownership Validation)
    -- ==========================================================================
    SELECT COUNT(*) INTO v_prop_count
    FROM "Property"
    WHERE "domain" = 'good-demo.unifinitylab.com';

    IF v_prop_count > 1 THEN
        RAISE EXCEPTION 'ABORT [Property Security]: Ambiguous/duplicate properties found for good-demo.unifinitylab.com (count: %).', v_prop_count;
    ELSIF v_prop_count = 1 THEN
        SELECT "id", "entityId"
        INTO v_existing_prop_id, v_existing_prop_entity_id
        FROM "Property"
        WHERE "domain" = 'good-demo.unifinitylab.com';

        IF v_existing_prop_entity_id IS NULL THEN
            RAISE EXCEPTION 'ABORT [Property Security]: Property for good-demo.unifinitylab.com exists with unassigned NULL entityId. Never claim unassigned properties silently.';
        ELSIF v_existing_prop_entity_id IS DISTINCT FROM v_entity_id THEN
            RAISE EXCEPTION 'ABORT [Property Security]: Property for good-demo.unifinitylab.com belongs to another entity (entityId: %).', v_existing_prop_entity_id;
        END IF;

        v_good_property_id := v_existing_prop_id;
        RAISE NOTICE '[3/5] Reusing verified existing Good DOM Property (id: %)', v_good_property_id;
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

        RAISE NOTICE '[3/5] Created new Good DOM Property (id: %)', v_good_property_id;
    END IF;

    -- ==========================================================================
    -- 4. Associate Sites with DEMO-LAB (Unified Scan Ownership & Precondition Checks)
    -- ==========================================================================
    -- 4a. Bad DOM Site: Enforce domain scan-ownership precondition BEFORE any Site action
    SELECT COUNT(*) INTO v_check_count
    FROM "Scan" sc
    LEFT JOIN "Property" p ON sc."propertyId" = p."id"
    WHERE sc."hostname" = 'bad-demo.unifinitylab.com'
      AND (
          (sc."entityId" IS NOT NULL AND sc."entityId" IS DISTINCT FROM v_entity_id) OR
          (sc."propertyId" IS NOT NULL AND sc."propertyId" IS DISTINCT FROM v_bad_property_id) OR
          (p."entityId" IS NOT NULL AND p."entityId" IS DISTINCT FROM v_entity_id) OR
          (p."domain" IS NOT NULL AND p."domain" IS DISTINCT FROM 'bad-demo.unifinitylab.com')
      );

    IF v_check_count > 0 THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: bad-demo.unifinitylab.com has % scan(s) associated with a foreign entity or property. Do not adopt foreign scans.',
            v_check_count;
    END IF;

    SELECT COUNT(*) INTO v_site_count
    FROM "Site"
    WHERE "domain" = 'bad-demo.unifinitylab.com';

    IF v_site_count > 1 THEN
        RAISE EXCEPTION 'ABORT [Site Security]: Duplicate Site records found for bad-demo.unifinitylab.com (count: %).', v_site_count;
    ELSIF v_site_count = 1 THEN
        SELECT "id", "entityId", "propertyId"
        INTO v_existing_site_id, v_existing_site_entity_id, v_existing_site_prop_id
        FROM "Site"
        WHERE "domain" = 'bad-demo.unifinitylab.com';

        -- Foreign ownership check null-safely
        IF (v_existing_site_entity_id IS NOT NULL AND v_existing_site_entity_id IS DISTINCT FROM v_entity_id) OR
           (v_existing_site_prop_id IS NOT NULL AND v_existing_site_prop_id IS DISTINCT FROM v_bad_property_id) THEN
            RAISE EXCEPTION 'ABORT [Site Security]: Site bad-demo.unifinitylab.com belongs to foreign entity (%) or property (%). Do not steal associations.',
                v_existing_site_entity_id, v_existing_site_prop_id;
        END IF;

        -- Unassigned check: safely link
        IF v_existing_site_entity_id IS NULL OR v_existing_site_prop_id IS NULL THEN
            UPDATE "Site"
            SET "propertyId" = v_bad_property_id,
                "entityId"   = v_entity_id,
                "updatedAt"  = NOW()
            WHERE "id" = v_existing_site_id;

            v_bad_site_id := v_existing_site_id;
            RAISE NOTICE '[4a/5] Associated unassigned Site bad-demo (id: %) to DEMO-LAB and Bad DOM property', v_bad_site_id;
        ELSE
            v_bad_site_id := v_existing_site_id;
            RAISE NOTICE '[4a/5] Reusing correctly linked Site bad-demo (id: %)', v_bad_site_id;
        END IF;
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

        RAISE NOTICE '[4a/5] Created new Site bad-demo (id: %) linked to DEMO-LAB', v_bad_site_id;
    END IF;

    -- 4b. Good DOM Site: Enforce domain scan-ownership precondition BEFORE any Site action
    SELECT COUNT(*) INTO v_check_count
    FROM "Scan" sc
    LEFT JOIN "Property" p ON sc."propertyId" = p."id"
    WHERE sc."hostname" = 'good-demo.unifinitylab.com'
      AND (
          (sc."entityId" IS NOT NULL AND sc."entityId" IS DISTINCT FROM v_entity_id) OR
          (sc."propertyId" IS NOT NULL AND sc."propertyId" IS DISTINCT FROM v_good_property_id) OR
          (p."entityId" IS NOT NULL AND p."entityId" IS DISTINCT FROM v_entity_id) OR
          (p."domain" IS NOT NULL AND p."domain" IS DISTINCT FROM 'good-demo.unifinitylab.com')
      );

    IF v_check_count > 0 THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: good-demo.unifinitylab.com has % scan(s) associated with a foreign entity or property. Do not adopt foreign scans.',
            v_check_count;
    END IF;

    SELECT COUNT(*) INTO v_site_count
    FROM "Site"
    WHERE "domain" = 'good-demo.unifinitylab.com';

    IF v_site_count > 1 THEN
        RAISE EXCEPTION 'ABORT [Site Security]: Duplicate Site records found for good-demo.unifinitylab.com (count: %).', v_site_count;
    ELSIF v_site_count = 1 THEN
        SELECT "id", "entityId", "propertyId"
        INTO v_existing_site_id, v_existing_site_entity_id, v_existing_site_prop_id
        FROM "Site"
        WHERE "domain" = 'good-demo.unifinitylab.com';

        IF (v_existing_site_entity_id IS NOT NULL AND v_existing_site_entity_id IS DISTINCT FROM v_entity_id) OR
           (v_existing_site_prop_id IS NOT NULL AND v_existing_site_prop_id IS DISTINCT FROM v_good_property_id) THEN
            RAISE EXCEPTION 'ABORT [Site Security]: Site good-demo.unifinitylab.com belongs to foreign entity (%) or property (%). Do not steal associations.',
                v_existing_site_entity_id, v_existing_site_prop_id;
        END IF;

        IF v_existing_site_entity_id IS NULL OR v_existing_site_prop_id IS NULL THEN
            UPDATE "Site"
            SET "propertyId" = v_good_property_id,
                "entityId"   = v_entity_id,
                "updatedAt"  = NOW()
            WHERE "id" = v_existing_site_id;

            v_good_site_id := v_existing_site_id;
            RAISE NOTICE '[4b/5] Associated unassigned Site good-demo (id: %) to DEMO-LAB and Good DOM property', v_good_site_id;
        ELSE
            v_good_site_id := v_existing_site_id;
            RAISE NOTICE '[4b/5] Reusing correctly linked Site good-demo (id: %)', v_good_site_id;
        END IF;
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

        RAISE NOTICE '[4b/5] Created new Site good-demo (id: %) linked to DEMO-LAB', v_good_site_id;
    END IF;

    -- ==========================================================================
    -- 5. Mandatory Reference Scan Association (Strict Validation)
    -- ==========================================================================
    SELECT COUNT(*) INTO v_scan_count
    FROM "Scan"
    WHERE "scanId" = 'scan_1795871303051_5etxpmd';

    IF v_scan_count = 0 THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Mandatory reference scan "scan_1795871303051_5etxpmd" not found in database. Provisioning cannot proceed without reference scan.';
    ELSIF v_scan_count > 1 THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Multiple records found for scanId "scan_1795871303051_5etxpmd" (count: %).', v_scan_count;
    END IF;

    SELECT "id", "hostname", "seedUrl", "status", "propertyId", "entityId"
    INTO v_scan_uuid, v_scan_hostname, v_scan_seed_url, v_scan_status, v_scan_prop_id, v_scan_entity_id
    FROM "Scan"
    WHERE "scanId" = 'scan_1795871303051_5etxpmd';

    -- Validate hostname null-safely
    IF v_scan_hostname IS DISTINCT FROM 'bad-demo.unifinitylab.com' THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Reference scan hostname mismatch. Expected "bad-demo.unifinitylab.com", found "%"', v_scan_hostname;
    END IF;

    -- Tighten: Validate exact expected seed URL (allowing optional trailing slash)
    IF v_scan_seed_url IS DISTINCT FROM 'https://bad-demo.unifinitylab.com/' AND
       v_scan_seed_url IS DISTINCT FROM 'https://bad-demo.unifinitylab.com' THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Reference scan seedUrl mismatch. Expected exact "https://bad-demo.unifinitylab.com/", found "%"', v_scan_seed_url;
    END IF;

    -- Validate completed status null-safely
    IF v_scan_status IS DISTINCT FROM 'completed' THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Reference scan status is not "completed". Found "%"', v_scan_status;
    END IF;

    -- Validate ownership null-safely: either unassigned or already correctly linked
    IF (v_scan_entity_id IS NOT NULL AND v_scan_entity_id IS DISTINCT FROM v_entity_id) OR
       (v_scan_prop_id IS NOT NULL AND v_scan_prop_id IS DISTINCT FROM v_bad_property_id) THEN
        RAISE EXCEPTION 'ABORT [Scan Security]: Reference scan is already associated with an unrelated entity (%) or property (%). Do not overwrite tenant associations.',
            v_scan_entity_id, v_scan_prop_id;
    END IF;

    -- Apply association if unassigned
    IF v_scan_entity_id IS NULL OR v_scan_prop_id IS NULL THEN
        UPDATE "Scan"
        SET "propertyId" = v_bad_property_id,
            "entityId"   = v_entity_id,
            "updatedAt"  = NOW()
        WHERE "id" = v_scan_uuid;

        RAISE NOTICE '[5/5] Associated reference scan scan_1795871303051_5etxpmd (uuid: %) to DEMO-LAB and Bad DOM property', v_scan_uuid;
    ELSE
        RAISE NOTICE '[5/5] Reference scan scan_1795871303051_5etxpmd is already correctly associated';
    END IF;

    -- ==========================================================================
    -- 6. Comprehensive Pre-Commit Invariant Assertions
    -- ==========================================================================
    -- Invariant 1: Exactly 1 Entity with code DEMO-LAB
    SELECT COUNT(*) INTO v_check_count FROM "Entity" WHERE "code" = 'DEMO-LAB';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [1/8]: Expected exactly 1 Entity DEMO-LAB, found %', v_check_count;
    END IF;

    -- Invariant 2: Exactly 1 Bad DOM Property for DEMO-LAB
    SELECT COUNT(*) INTO v_check_count 
    FROM "Property" 
    WHERE "entityId" = v_entity_id AND "domain" = 'bad-demo.unifinitylab.com';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [2/8]: Expected exactly 1 Bad DOM Property for DEMO-LAB, found %', v_check_count;
    END IF;

    -- Invariant 3: Exactly 1 Good DOM Property for DEMO-LAB
    SELECT COUNT(*) INTO v_check_count 
    FROM "Property" 
    WHERE "entityId" = v_entity_id AND "domain" = 'good-demo.unifinitylab.com';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [3/8]: Expected exactly 1 Good DOM Property for DEMO-LAB, found %', v_check_count;
    END IF;

    -- Invariant 4: Zero foreign or unassigned properties for the demo domains
    SELECT COUNT(*) INTO v_check_count
    FROM "Property"
    WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
      AND "entityId" IS DISTINCT FROM v_entity_id;
    IF v_check_count <> 0 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [4/8]: Found % property records for demo domains with foreign or NULL entityId', v_check_count;
    END IF;

    -- Invariant 5: Exactly 1 Bad DOM Site correctly linked to DEMO-LAB and Bad DOM Property
    SELECT COUNT(*) INTO v_check_count
    FROM "Site"
    WHERE "domain" = 'bad-demo.unifinitylab.com'
      AND "entityId" = v_entity_id
      AND "propertyId" = v_bad_property_id;
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [5/8]: Bad DOM Site not correctly linked to DEMO-LAB and Bad DOM property (count: %)', v_check_count;
    END IF;

    -- Invariant 6: Exactly 1 Good DOM Site correctly linked to DEMO-LAB and Good DOM Property
    SELECT COUNT(*) INTO v_check_count
    FROM "Site"
    WHERE "domain" = 'good-demo.unifinitylab.com'
      AND "entityId" = v_entity_id
      AND "propertyId" = v_good_property_id;
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [6/8]: Good DOM Site not correctly linked to DEMO-LAB and Good DOM property (count: %)', v_check_count;
    END IF;

    -- Invariant 7 (Corrected): Explicit NULL detection, domain-to-property verification, zero duplicates
    -- 7a: Exactly 1 Bad DOM Site total in database
    SELECT COUNT(*) INTO v_check_count FROM "Site" WHERE "domain" = 'bad-demo.unifinitylab.com';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [7a/8]: Expected exactly 1 Bad DOM Site record, found %', v_check_count;
    END IF;

    -- 7b: Exactly 1 Good DOM Site total in database
    SELECT COUNT(*) INTO v_check_count FROM "Site" WHERE "domain" = 'good-demo.unifinitylab.com';
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [7b/8]: Expected exactly 1 Good DOM Site record, found %', v_check_count;
    END IF;

    -- 7c: Explicit NULL detection: No demo Site has NULL entityId or NULL propertyId
    SELECT COUNT(*) INTO v_check_count
    FROM "Site"
    WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
      AND ("entityId" IS NULL OR "propertyId" IS NULL);
    IF v_check_count <> 0 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [7c/8]: Found % demo Site record(s) with NULL entityId or propertyId', v_check_count;
    END IF;

    -- 7d: Exact domain-to-property exclusivity & zero cross-domain or foreign linking
    SELECT COUNT(*) INTO v_check_count
    FROM "Site"
    WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
      AND (
          "entityId" IS DISTINCT FROM v_entity_id OR
          ("domain" = 'bad-demo.unifinitylab.com' AND "propertyId" IS DISTINCT FROM v_bad_property_id) OR
          ("domain" = 'good-demo.unifinitylab.com' AND "propertyId" IS DISTINCT FROM v_good_property_id)
      );
    IF v_check_count <> 0 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [7d/8]: Found % malformed or cross-domain linked demo Site records', v_check_count;
    END IF;

    -- Invariant 8: Exactly 1 reference scan correctly linked to Bad DOM Property and DEMO-LAB
    SELECT COUNT(*) INTO v_check_count
    FROM "Scan"
    WHERE "scanId" = 'scan_1795871303051_5etxpmd'
      AND "entityId" = v_entity_id
      AND "propertyId" = v_bad_property_id;
    IF v_check_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT FAILED [8/8]: Mandatory reference scan not correctly linked to DEMO-LAB and Bad DOM property (count: %)', v_check_count;
    END IF;

    RAISE NOTICE '============================================================';
    RAISE NOTICE 'All integrity invariants verified. Transaction committing.';
    RAISE NOTICE '============================================================';
END $$;

COMMIT;
