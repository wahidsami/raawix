# RAAWI X — STAGING DEMO-LAB ENTITY & PROPERTY PROVISIONING RUNBOOK
## Mission: RAAWI-05.10-C1.1 (Staging Provisioning Safety Corrections)

**Target Environment:** Staging PostgreSQL (`test-api.unifinitylab.com`)  
**Database:** PostgreSQL 15+ (Prisma schema `public`)  
**Associated Domains:**
- `bad-demo.unifinitylab.com` (Bad DOM Demo Lab — Primary)
- `good-demo.unifinitylab.com` (Good DOM Baseline — Secondary)
- `test-api.unifinitylab.com` (Scanner & Widget API Backend)

**Mandatory Reference Scan:** `scan_1795871303051_5etxpmd`

---

## 1. Safety Rules & Operational Constraints

> [!CAUTION]
> **STRICT EXECUTION PROTOCOL:**
> 1. AI agents are strictly prohibited from executing SQL directly against staging or production databases.
> 2. Execution must be performed exclusively by the authorized Product Owner or DevOps engineer via Coolify Terminal or direct `psql`.
> 3. Step 0 (Database Backup) is **mandatory** prior to running any provisioning script.
> 4. `RAAWI_DEMO_LAB_STAGING_PROVISION.sql` executes within an atomic transaction (`BEGIN; ... COMMIT;`). If any invariant assertion fails, the entire transaction rolls back automatically.

---

## 2. Step 0: Pre-Execution Safety Backup

Before executing any SQL, create an isolated logical backup of the affected tables:

```bash
# Set staging connection string or credentials
STAGING_PG_URL="postgresql://<user>:<password>@<staging-host>:5432/<staging-db>"

# Create timestamped table-level backup
pg_dump "${STAGING_PG_URL}" \
  -t '"Entity"' \
  -t '"Property"' \
  -t '"Site"' \
  -t '"Scan"' \
  -f "staging_pre_demo_lab_backup_$(date +%Y%m%d_%H%M%S).sql"
```

Verify that the backup file is created and non-empty before proceeding.

---

## 3. Step 1: Preflight Diagnostic Inspection

Execute the read-only preflight diagnostic suite to confirm staging database readiness:

```bash
psql "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
```

### Preflight Evaluation Checklist

| Query | Expected Value | Action if Deviated |
|:---|:---|:---|
| **1. Entity Check** | 0 rows, or 1 row with `preflight_assessment = 'VALID_FOR_REUSE'` | If `CONFIG_MISMATCH_BLOCKING` or `NAME_CONFLICT_WARNING`, STOP. An unrelated entity with conflicting configuration exists. |
| **2. Property Check** | 0 rows, or rows with `ownership_status = 'VALID_FOR_REUSE'` | If `UNASSIGNED_PROPERTY_BLOCKING` or `FOREIGN_OWNED_BLOCKING`, STOP. Unassigned or foreign properties must not be claimed silently. |
| **3. Site Check** | 1 row for `bad-demo.unifinitylab.com` with `site_readiness = 'UNASSIGNED_READY_FOR_LINK'` | If `FOREIGN_ENTITY_BLOCKING` or `MISMATCHED_PROPERTY_BLOCKING`, STOP. Site belongs to another tenant. |
| **4. Scan Check** | Exactly 1 row for `scan_1795871303051_5etxpmd` with `scan_readiness = 'UNASSIGNED_READY_FOR_LINK'` | If 0 rows return, STOP. The reference scan is missing and must be completed by the crawler before provisioning. |
| **5. AssistiveMap Check** | ≥ 1 row with `has_map_json = true` and `has_label_overrides = true` | If false or 0 rows, assistive artifacts are missing from the scan. |
| **6. Gate Checklist** | `unassigned_properties_count = 0`, `foreign_properties_count = 0`, `mandatory_reference_scan_found = 1` | All gate conditions must be met before Step 2. |

---

## 4. Step 2: Execute Provisioning Script

Once the preflight evaluation passes, execute the transaction-safe provisioning script:

```bash
psql "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_PROVISION.sql
```

### Expected Output Logs

```text
============================================================
Starting safe provisioning for DEMO-LAB in staging database
Mission: RAAWI-05.10-C1.1
============================================================
NOTICE:  [1/5] Created new Entity DEMO-LAB (id: <uuid>)
NOTICE:  [2/5] Created new Bad DOM Property (id: <uuid>)
NOTICE:  [3/5] Created new Good DOM Property (id: <uuid>)
NOTICE:  [4a/5] Associated unassigned Site bad-demo (id: ccecd810-2174-4945-9203-8b7853c8a873) to DEMO-LAB and Bad DOM property
NOTICE:  [4b/5] Created new Site good-demo (id: <uuid>) linked to DEMO-LAB
NOTICE:  [5/5] Associated reference scan scan_1795871303051_5etxpmd (uuid: <uuid>) to DEMO-LAB and Bad DOM property
============================================================
NOTICE:  All 8 integrity invariants verified. Transaction committing.
============================================================
COMMIT
```

*(Note: On a subsequent or idempotent re-run, steps output `Reusing verified existing...` and commit identically without error).*

---

## 5. Step 3: Post-Provisioning Verification

Execute the read-only verification suite:

```bash
psql "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_VERIFY.sql
```

### Expected Verification Results

#### Query 1: Entity Verification
```text
 entity_id |   code   |         nameEn         |             nameAr             |  type   | status | properties_count | sites_count | scans_count 
-----------+----------+------------------------+--------------------------------+---------+--------+------------------+-------------+-------------
 <uuid>    | DEMO-LAB | Accessibility Demo Lab | مختبر إمكانية الوصول التجريبي   | private | active |                2 |           2 |           1
(1 row)
```

#### Query 2: Property Verification
```text
  property_id |           domain          |   displayNameEn   |     displayNameAr      | isPrimary | entity_code | correctly_linked 
--------------+---------------------------+-------------------+------------------------+-----------+-------------+------------------
 <bad-prop-id>| bad-demo.unifinitylab.com | Bad DOM Demo Lab  | صفحة ب - مختبر العيوب   | t         | DEMO-LAB    | t
 <good-prop-id>| good-demo.unifinitylab.com| Good DOM Baseline | صفحة أ - الأساس المعياري| f         | DEMO-LAB    | t
(2 rows)
```

#### Query 3: Site Verification
```text
               site_id                |        site_domain        |      property_domain      | entity_code | property_link_valid | entity_link_valid | page_versions_count 
--------------------------------------+---------------------------+---------------------------+-------------+---------------------+-------------------+---------------------
 ccecd810-2174-4945-9203-8b7853c8a873 | bad-demo.unifinitylab.com  | bad-demo.unifinitylab.com  | DEMO-LAB    | t                   | t                 |                   1
 <good-site-id>                       | good-demo.unifinitylab.com | good-demo.unifinitylab.com | DEMO-LAB    | t                   | t                 |                   0
(2 rows)
```

#### Query 4: Reference Scan Verification
```text
           scanId           |              seedUrl               |         hostname          |  status   |      property_domain      | is_primary_property | entity_code | scan_property_valid | scan_entity_valid 
----------------------------+------------------------------------+---------------------------+-----------+---------------------------+---------------------+-------------+---------------------+-------------------
 scan_1795871303051_5etxpmd | https://bad-demo.unifinitylab.com/ | bad-demo.unifinitylab.com | completed | bad-demo.unifinitylab.com | t                   | DEMO-LAB    | t                   | t
(1 row)
```

#### Query 5: AssistiveMap Overrides Verification
```text
            canonicalUrl            |           scanId           | name_input_label | email_input_label |  program_select_label  |                    consent_label                     | has_hero_image_alt 
------------------------------------+----------------------------+------------------+-------------------+------------------------+------------------------------------------------------+--------------------
 https://bad-demo.unifinitylab.com/ | scan_1795871303051_5etxpmd | Full Legal Name  | Email Address     | Select Service Program | I confirm that the information provided is accurate. | t
(1 row)
```

#### Query 6: Negative Anomaly Verification (Must all be 0)
```text
 duplicate_entities | duplicate_bad_properties | duplicate_good_properties | unassigned_properties | foreign_owned_properties | duplicate_bad_sites | duplicate_good_sites | unassigned_sites | foreign_or_mismatched_sites | missing_reference_scan | scan_link_anomalies 
--------------------+--------------------------+---------------------------+-----------------------+--------------------------+---------------------+----------------------+------------------+-----------------------------+------------------------+---------------------
                  0 |                        0 |                         0 |                     0 |                        0 |                   0 |                    0 |                0 |                           0 |                      0 |                   0
(1 row)
```

---

## 6. Step 4: Live HTTP API Verification

Verify that the staging scanner backend correctly resolves the tenant and delivers the page package and telemetry CORS preflights.

### 4a. Page-Package Retrieval Endpoint

> [!IMPORTANT]
> **API Contract:** The scanner endpoint is `GET /api/widget/page-package`.
> Required query parameters: `url` and `entityCode`.

Execute via curl:

```bash
curl -i "https://test-api.unifinitylab.com/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F&entityCode=DEMO-LAB" \
  -H "Origin: https://bad-demo.unifinitylab.com"
```

**Expected HTTP Response:**
- Status: `HTTP/1.1 200 OK`
- Headers:
  - `Access-Control-Allow-Origin: https://bad-demo.unifinitylab.com`
  - `Content-Type: application/json; charset=utf-8`
- Body:
  ```json
  {
    "pageVersionId": "<uuid>",
    "matchedUrl": "https://bad-demo.unifinitylab.com/",
    "matchConfidence": "high",
    "fingerprint": { ... },
    "assistiveMap": {
      "labelOverrides": {
        "#bad-name-input": { "label": "Full Legal Name", "source": "heuristics" },
        "#bad-email-input": { "label": "Email Address", "source": "heuristics" },
        "#bad-program-select": { "label": "Select Service Program", "source": "heuristics" },
        "#bad-consent": { "label": "I confirm that the information provided is accurate.", "source": "heuristics" }
      },
      "imageDescriptions": {
        "#fix-hero-img": { "alt": "Inclusive modern digital public services illustration", "source": "ai" }
      }
    }
  }
  ```

---

### 4b. Telemetry Preflight CORS Check

Execute via curl:

```bash
curl -i -X OPTIONS "https://test-api.unifinitylab.com/api/v1/telemetry/events" \
  -H "Origin: https://bad-demo.unifinitylab.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type, X-Entity-Code"
```

**Expected HTTP Response:**
- Status: `HTTP/1.1 204 No Content`
- Headers:
  - `Access-Control-Allow-Origin: https://bad-demo.unifinitylab.com`
  - `Access-Control-Allow-Headers: Content-Type, Authorization, X-Entity-Code, x-entity-code, X-Site-Id, x-site-id`
  - `Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS, PATCH`

---

## 7. Safe Compensating Rollback Procedure

> [!WARNING]
> **RESTORATION POLICY:**
> - If any unexpected database conflict occurs, **the safest course of action is restoring from the Step 0 pg_dump backup**.
> - Do **not** execute indiscriminate `DELETE` statements.
> - The compensating SQL below selectively disassociates the records while strictly preserving all pre-existing records and data.

```sql
-- ==============================================================================
-- RAAWI X — SAFE COMPENSATING ROLLBACK SCRIPT
-- Mission: RAAWI-05.10-C1.1
-- Mode: Transaction-safe, non-destructive dissociation
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_entity_id UUID;
    v_bad_prop_id UUID;
    v_good_prop_id UUID;
BEGIN
    SELECT "id" INTO v_entity_id FROM "Entity" WHERE "code" = 'DEMO-LAB';

    IF v_entity_id IS NULL THEN
        RAISE NOTICE 'Entity DEMO-LAB does not exist. Nothing to revert.';
        RETURN;
    END IF;

    -- 1. Restore Scan: Revert scan associations to NULL (original state)
    UPDATE "Scan"
    SET "propertyId" = NULL,
        "entityId"   = NULL,
        "updatedAt"  = NOW()
    WHERE "scanId" = 'scan_1795871303051_5etxpmd'
      AND "entityId" = v_entity_id;
    RAISE NOTICE '[1/5] Reverted reference scan associations to NULL';

    -- 2. Restore Bad DOM Site: Revert Site associations to NULL (original unassigned state)
    UPDATE "Site"
    SET "propertyId" = NULL,
        "entityId"   = NULL,
        "updatedAt"  = NOW()
    WHERE "domain" = 'bad-demo.unifinitylab.com'
      AND "entityId" = v_entity_id;
    RAISE NOTICE '[2/5] Restored Bad DOM Site to unassigned state';

    -- 3. Good DOM Site: Only delete if created by provisioning and has NO page versions
    DELETE FROM "Site" s
    WHERE s."domain" = 'good-demo.unifinitylab.com'
      AND s."entityId" = v_entity_id
      AND NOT EXISTS (SELECT 1 FROM "PageVersion" pv WHERE pv."siteId" = s."id")
      AND NOT EXISTS (SELECT 1 FROM "WidgetEvent" we WHERE we."siteId" = s."id");
    RAISE NOTICE '[3/5] Cleaned Good DOM Site (if newly created with 0 dependent rows)';

    -- 4. Delete Properties created for DEMO-LAB (only if no scans remain attached)
    DELETE FROM "Property" p
    WHERE p."entityId" = v_entity_id
      AND p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
      AND NOT EXISTS (SELECT 1 FROM "Scan" sc WHERE sc."propertyId" = p."id");
    RAISE NOTICE '[4/5] Deleted demo properties (verified 0 attached scans)';

    -- 5. Delete DEMO-LAB Entity (only if no properties, scans or contacts remain)
    DELETE FROM "Entity" e
    WHERE e."id" = v_entity_id
      AND NOT EXISTS (SELECT 1 FROM "Property" p WHERE p."entityId" = e."id")
      AND NOT EXISTS (SELECT 1 FROM "Scan" sc WHERE sc."entityId" = e."id")
      AND NOT EXISTS (SELECT 1 FROM "EntityContact" ec WHERE ec."entityId" = e."id");
    RAISE NOTICE '[5/5] Deleted DEMO-LAB Entity (verified 0 child references)';

    RAISE NOTICE 'Compensating rollback completed safely.';
END $$;

COMMIT;
```
