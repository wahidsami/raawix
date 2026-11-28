# RAAWI X — STAGING ENTITY PROVISIONING RUNBOOK
## Safe Provisioning of `DEMO-LAB` Entity, Properties & Scan Associations

**Mission:** `RAAWIX-M0510-C1`  
**Target Environment:** Staging PostgreSQL Database (`test-api.unifinitylab.com`)  
**Target Entity:** `DEMO-LAB` (Accessibility Demo Lab)  
**Associated Domains:** `bad-demo.unifinitylab.com` & `good-demo.unifinitylab.com`  
**Reference Scan:** `scan_1795871303051_5etxpmd`

---

## 1. Prerequisites & Execution Access

To execute these operations, an authorized database administrator requires:
1. `psql` command-line access or a PostgreSQL client (e.g., DBeaver, pgAdmin, or direct Docker/Coolify terminal) connected to the staging database via `DATABASE_URL`.
2. The three SQL script deliverables:
   - `RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql`
   - `RAAWI_DEMO_LAB_STAGING_PROVISION.sql`
   - `RAAWI_DEMO_LAB_STAGING_VERIFY.sql`

---

## 2. Step 1: Pre-Execution Inspection (Preflight)

Execute the read-only preflight script to inspect existing records:

```bash
psql "$DATABASE_URL" -f RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
```

### Preflight Evaluation Checklist

- [ ] **Query 1:** Confirm `DEMO-LAB` does not exist, or exists with valid demo name.
- [ ] **Query 2:** Confirm neither `bad-demo.unifinitylab.com` nor `good-demo.unifinitylab.com` belongs to an unrelated client tenant.
- [ ] **Query 3:** Confirm Bad DOM Site exists (`ccecd810-2174-4945-9203-8b7853c8a873`) with `propertyId: NULL`.
- [ ] **Query 4:** Confirm reference scan `scan_1795871303051_5etxpmd` exists with `status = 'completed'` and `propertyId: NULL`.
- [ ] **Query 5:** Confirm AssistiveMap data (4 form labelOverrides, 1 imageDescription) is present.

---

## 3. Step 2: Database Backup Recommendation

Before running mutations on any shared environment, capture a lightweight schema and data backup of the affected tables:

```bash
pg_dump "$DATABASE_URL" \
  --table='"Entity"' \
  --table='"Property"' \
  --table='"Site"' \
  --table='"Scan"' \
  --file="raawi_staging_pre_demo_lab_$(date +%Y%m%d_%H%M%S).sql"
```

---

## 4. Step 3: Atomic Provisioning Execution

Execute the transaction-safe provisioning script:

```bash
psql "$DATABASE_URL" -f RAAWI_DEMO_LAB_STAGING_PROVISION.sql
```

### Safety Features of `RAAWI_DEMO_LAB_STAGING_PROVISION.sql`
1. **Explicit Transaction Block (`BEGIN ... COMMIT`):** Any raised error or constraint failure immediately rolls back all statements.
2. **Dynamic UUIDs:** No hardcoded primary keys. Uses `gen_random_uuid()` to prevent collisions.
3. **Idempotent:** Reuses existing `Entity` and `Property` IDs if already created.
4. **Ownership Conflict Guard:** Aborts if either demo domain is registered to another entity.
5. **Pre-Commit Integrity Assertions:** Asserts exact row counts (1 Entity, 2 Properties, 2 Sites, 1 linked reference Scan) before issuing `COMMIT`.

---

## 5. Step 4: Post-Provisioning Verification

Execute the verification suite to prove complete integrity:

```bash
psql "$DATABASE_URL" -f RAAWI_DEMO_LAB_STAGING_VERIFY.sql
```

### Expected Output Summary

1. **Entity:** Exactly 1 row for `DEMO-LAB`, `type = 'private'`, `status = 'active'`, `properties_count = 2`, `sites_count = 2`, `scans_count = 1`.
2. **Properties:** 2 rows (`bad-demo.unifinitylab.com` primary, `good-demo.unifinitylab.com` secondary), both linked to `DEMO-LAB`.
3. **Sites:** Both `bad-demo` and `good-demo` point to their respective properties and `DEMO-LAB`.
4. **Scan:** `scan_1795871303051_5etxpmd` points to `bad-demo.unifinitylab.com` Property and `DEMO-LAB` Entity.
5. **AssistiveMap:** All 4 form label overrides and hero image alt text are verified intact.
6. **Negative Anomaly Check:** `foreign_tenant_conflicts = 0`.

---

## 6. Step 5: Live API Verification (Post-Redeployment)

Once the database is provisioned and the staging API service is redeployed from `feature/semantic-core`:

```bash
# 1. Test Page-Package Retrieval with Entity Code and Language Toggle
curl -s -i "https://test-api.unifinitylab.com/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F%3Flang%3Dar&entityCode=DEMO-LAB"

# Expected: HTTP 200 OK
# Response must contain entityCode="DEMO-LAB", matchConfidence="high", and assistiveMap with 4 labelOverrides and 1 imageDescription.

# 2. Test Telemetry Preflight OPTIONS
curl -s -i -X OPTIONS "https://test-api.unifinitylab.com/api/widget/telemetry" \
  -H "Origin: https://bad-demo.unifinitylab.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type, x-entity-code"

# Expected: HTTP 204 No Content
# Header: Access-Control-Allow-Headers must contain X-Entity-Code, x-entity-code.
```

---

## 7. Rollback & Compensating Recovery Plan

If an unexpected condition requires reverting the changes:

### Automatic In-Flight Rollback
If any step in `RAAWI_DEMO_LAB_STAGING_PROVISION.sql` encounters a conflict, the PL/pgSQL block raises an exception and PostgreSQL automatically aborts the entire transaction with zero modifications committed.

### Compensating Rollback Script
If the script was committed and needs to be undone cleanly without touching unrelated data:

```sql
BEGIN;

-- 1. Unlink reference scan from DEMO-LAB
UPDATE "Scan"
SET "entityId" = NULL,
    "propertyId" = NULL,
    "updatedAt" = NOW()
WHERE "scanId" = 'scan_1795871303051_5etxpmd';

-- 2. Unlink Bad DOM and Good DOM sites
UPDATE "Site"
SET "propertyId" = NULL,
    "entityId" = NULL,
    "updatedAt" = NOW()
WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');

-- 3. Delete DEMO-LAB properties
DELETE FROM "Property"
WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
  AND "entityId" IN (SELECT "id" FROM "Entity" WHERE "code" = 'DEMO-LAB');

-- 4. Delete DEMO-LAB entity
DELETE FROM "Entity"
WHERE "code" = 'DEMO-LAB';

COMMIT;
```
