# RAAWI X — STAGING DEMO-LAB ENTITY & PROPERTY PROVISIONING RUNBOOK
## Mission: RAAWI-05.10-C1.2 (Final Staging Execution Safety Review)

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
> 3. All SQL commands must be invoked with `-X -v ON_ERROR_STOP=1` to guarantee a clean environment and immediate, nonzero termination on any error.
> 4. Step 0 (Full Database Custom-Format Backup) is **mandatory** prior to running any provisioning script.
> 5. `RAAWI_DEMO_LAB_STAGING_PROVISION.sql` executes within an atomic transaction (`BEGIN; ... COMMIT;`). If any invariant assertion fails, the entire transaction rolls back automatically.
> 6. **DO NOT EXECUTE GENERIC ROLLBACK SCRIPTS.** Blanket deletion or dissociation scripts cannot know whether an entity, property, or site was pre-existing or created by this run, and will cause catastrophic data loss.
> 7. **DO NOT RESTORE PLAIN SQL DUMPS DIRECTLY OVER AN ACTIVE DATABASE.** Restoring plain SQL dumps into existing schemas triggers table existence conflicts and relation errors that abort under `ON_ERROR_STOP=1`. Restoration must follow the Disaster Recovery architecture in Section 7.

---

## 2. Step 0: Pre-Execution Full Database Backup (`pg_dump -Fc`)

Before executing any provisioning SQL, create a complete, compressed, custom-format database backup using PostgreSQL's native `pg_dump -Fc`:

```bash
# Set staging connection string
STAGING_PG_URL="postgresql://<user>:<password>@<staging-host>:5432/<staging-db>"

# Generate timestamped custom-format archive
BACKUP_FILE="staging_full_backup_$(date +%Y%m%d_%H%M%S).dump"

pg_dump -Fc -Z 6 --no-owner --no-privileges "${STAGING_PG_URL}" -f "${BACKUP_FILE}"
```

### Backup Verification

Verify that the backup archive was created, is non-empty, and its table of contents can be read:

```bash
# 1. Check file size
ls -lh "${BACKUP_FILE}"

# 2. Verify archive readability and list contained relations
pg_restore -l "${BACKUP_FILE}" | head -n 25
```

---

## 3. Step 1: Preflight Diagnostic Inspection

Execute the read-only preflight diagnostic suite to confirm staging database readiness:

```bash
psql -X -v ON_ERROR_STOP=1 "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql
```

### Preflight Evaluation Checklist

| Query | Target / Domain | Expected Value | Action if Deviated |
|:---|:---|:---|:---|
| **1. Entity Check** | `DEMO-LAB` | 0 rows, or 1 row with `preflight_assessment = 'VALID_FOR_REUSE'` | If `CONFIG_MISMATCH_BLOCKING` or `NAME_CONFLICT_WARNING`, STOP. An unrelated entity with conflicting configuration exists. |
| **2. Property Check** | `bad-demo` & `good-demo` | 0 rows, or rows with `ownership_status = 'VALID_FOR_REUSE'` | If `UNASSIGNED_PROPERTY_BLOCKING` or `FOREIGN_OWNED_BLOCKING`, STOP. Unassigned or foreign properties must not be claimed silently. |
| **3. Site Check (Bad DOM)** | `bad-demo.unifinitylab.com` | Exactly 1 row with `site_readiness` in (`UNASSIGNED_READY_FOR_LINK`, `VALID_FOR_REUSE`) | If `FOREIGN_ENTITY_BLOCKING` or `MISMATCHED_PROPERTY_BLOCKING`, STOP. Site belongs to another tenant. |
| **3. Site Check (Good DOM)** | `good-demo.unifinitylab.com` | 0 rows, or 1 row with `site_readiness` in (`UNASSIGNED_READY_FOR_LINK`, `VALID_FOR_REUSE`) | If foreign-owned or mismatched, STOP. |
| **4. Scan Check** | `scan_1795871303051_5etxpmd` | Exactly 1 row with `scan_readiness` in (`UNASSIGNED_READY_FOR_LINK`, `ALREADY_CORRECTLY_LINKED`) | If 0 rows return, STOP. The reference scan is missing and must be completed by the crawler before provisioning. |
| **5. AssistiveMap Check** | Bad DOM reference scan | ≥ 1 row with `has_map_json = true` and `has_label_overrides = true` | If false or 0 rows, assistive artifacts are missing from the scan. |
| **6. Gate Checklist** | Full summary | `existing_demo_entities: 0-1`<br>`bad_properties_count: <= 1`<br>`good_properties_count: <= 1`<br>`unassigned_properties_count: 0`<br>`foreign_properties_count: 0`<br>`bad_sites_count: 1`<br>`good_sites_count: 0-1`<br>`foreign_sites_count: 0`<br>`mandatory_reference_scan_found: 1` | All gate conditions must be met before Step 2. |

---

## 4. Step 2: Execute Provisioning Script

Once the preflight evaluation passes, execute the transaction-safe provisioning script:

```bash
psql -X -v ON_ERROR_STOP=1 "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_PROVISION.sql
```

### Expected Output Logs

```text
============================================================
Starting safe provisioning for DEMO-LAB in staging database
Mission: RAAWI-05.10-C1.2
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
psql -X -v ON_ERROR_STOP=1 "${STAGING_PG_URL}" -f RAAWI_DEMO_LAB_STAGING_VERIFY.sql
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

### 4a. Page-Package Retrieval Endpoint (Base URL)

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

### 4b. Arabic Language Regression Test (`?lang=ar`)

Verify that language parameter stripping and URL normalization correctly map the Arabic demo URL to the reference page version:

```bash
curl -i "https://test-api.unifinitylab.com/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F%3Flang%3Dar&entityCode=DEMO-LAB" \
  -H "Origin: https://bad-demo.unifinitylab.com"
```

**Expected HTTP Response:**
- Status: `HTTP/1.1 200 OK`
- Headers:
  - `Access-Control-Allow-Origin: https://bad-demo.unifinitylab.com`
  - `Content-Type: application/json; charset=utf-8`
- Body:
  - `matchConfidence`: `"high"`
  - `matchedUrl`: `"https://bad-demo.unifinitylab.com/"`
  - `assistiveMap`: Contains the exact expected `labelOverrides` and `imageDescriptions`.

---

### 4c. Telemetry Preflight CORS Check (`/api/widget/telemetry`)

> [!IMPORTANT]
> **Telemetry Route Contract:** The widget dispatches interaction analytics directly to `POST /api/widget/telemetry`.
> Preflight `OPTIONS` must validate allowed origins and headers (`X-Entity-Code`, `x-entity-code`).

Execute via curl:

```bash
curl -i -X OPTIONS "https://test-api.unifinitylab.com/api/widget/telemetry" \
  -H "Origin: https://bad-demo.unifinitylab.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type, x-entity-code"
```

**Expected HTTP Response:**
- Status: `HTTP/1.1 204 No Content`
- Headers:
  - `Access-Control-Allow-Origin: https://bad-demo.unifinitylab.com`
  - `Access-Control-Allow-Headers: Content-Type, X-API-Key, Authorization, DNT, User-Agent, X-Requested-With, If-Modified-Since, Cache-Control, Range, X-Entity-Code, x-entity-code`
  - `Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS`
  - `Access-Control-Max-Age: 86400`

---

### 4d. Telemetry Event Ingestion Check (`POST /api/widget/telemetry`)

Execute via curl:

```bash
curl -i -X POST "https://test-api.unifinitylab.com/api/widget/telemetry" \
  -H "Origin: https://bad-demo.unifinitylab.com" \
  -H "Content-Type: application/json" \
  -H "x-entity-code: DEMO-LAB" \
  -d '{"eventType":"page_view","pageUrl":"https://bad-demo.unifinitylab.com/","sessionId":"staging_verify_sess_1","entityCode":"DEMO-LAB"}'
```

**Expected HTTP Response:**
- Status: `HTTP/1.1 202 Accepted`
- Body:
  ```json
  {"accepted":true,"eventType":"page_view","tenantId":"DEMO-LAB"}
  ```

---

## 7. Disaster Recovery & Operational Rollback Architecture

Three distinct recovery scenarios must be recognized and handled according to their exact operational characteristics:

```mermaid
flowchart TD
    Issue[Operation or Verification Issue] --> CheckState{Was the transaction committed?}
    
    CheckState -->|No: Abort prior to COMMIT| ScenA[Scenario A: Automatic Rollback]
    ScenA --> ResA[PostgreSQL engine aborts transaction.<br>Zero mutations persist in DB.<br>No recovery actions required.]
    
    CheckState -->|Yes: Successfully committed| Decision{Nature of issue?}
    
    Decision -->|Business / Product decision to undo| ScenB[Scenario B: Post-Commit DBA Reconciliation]
    ScenB --> ResB[Inspect preflight snapshot.<br>Account for concurrent staging activity.<br>Surgically revert only demo records.]
    
    Decision -->|Data corruption / System failure| ScenC[Scenario C: Full Disaster Recovery]
    ScenC --> ResC[Deploy separate disposable target DB.<br>Execute pg_restore.<br>Verify relations before cutting over.]
```

---

### Scenario A: Provisioning Failure Before COMMIT (Automatic Transaction Rollback)

`RAAWI_DEMO_LAB_STAGING_PROVISION.sql` executes entirely within an explicit atomic transaction block:
```sql
BEGIN;
DO $$ ... $$;
COMMIT;
```
If any pre-condition check fails (e.g. missing reference scan, foreign tenant domain collision) or if any of the 8 pre-commit assertions fails:
- PostgreSQL immediately raises an exception.
- The entire transaction is automatically rolled back by the database engine.
- **State Guarantee:** Zero rows are inserted, updated, or deleted. The database remains in its exact pre-execution state.
- **Required Action:** Do NOT attempt database restoration. Simply inspect the logged error, resolve the precondition, and re-run.

---

### Scenario B: Post-Commit Operational Undo (DBA-Controlled Reconciliation)

If provisioning successfully committed, but a business or testing decision is made to undo or revert the demo lab configuration:

> [!CAUTION]
> **CONCURRENT STAGING WRITES POLICY:**
> Staging may have processed unrelated activity (e.g., crawler runs for other domains, user feedback, scanner settings updates, or concurrent scans) after Step 0.
> **DO NOT blindly restore the entire database backup over the active staging environment**, as doing so would destroy all unrelated work performed since the backup was taken.

**DBA Reconciliation Protocol:**
1. **Audit Preflight Snapshot:** Refer to the preflight query results captured in Step 1 to identify which exact records pre-existed.
2. **Surgical Disassociation:**
   - If `scan_1795871303051_5etxpmd` originally had `propertyId = NULL` and `entityId = NULL`, revert only those two columns on that specific scan.
   - If `bad-demo.unifinitylab.com` Site originally had `propertyId = NULL` and `entityId = NULL`, revert only those two columns on that specific site.
   - If `good-demo.unifinitylab.com` Site was newly inserted and has 0 dependent page versions or widget events, it may be removed. If it was pre-existing, revert its associations.
   - Only remove `DEMO-LAB` Properties and Entity if no concurrent or subsequent scans/relations depend on them.
3. Every corrective query must be reviewed by the DBA against live records before execution.

---

### Scenario C: Full Disaster Recovery (`pg_restore` into Disposable Database)

If a catastrophic database event occurs (e.g. storage corruption, accidental table truncation, or unrecoverable database state) requiring restoration from the Step 0 custom-format archive:

> [!IMPORTANT]
> **RESTORATION SAFETY RULE:**
> Never execute `psql < backup.sql` or restore directly into an active, populated database.
> The verified disaster recovery workflow restores the custom-format archive (`.dump`) into a **clean, separate database** using `pg_restore`.

#### 1. Provision a Clean Target Database
Connect to the staging PostgreSQL server via administrative credentials:
```bash
STAGING_ADMIN_URL="postgresql://<admin-user>:<admin-password>@<staging-host>:5432/postgres"

# Create a clean, isolated recovery database
psql -X -v ON_ERROR_STOP=1 "${STAGING_ADMIN_URL}" -c "CREATE DATABASE staging_recovery_verify;"
```

#### 2. Execute `pg_restore` into the Recovery Database
```bash
RECOVERY_DB_URL="postgresql://<user>:<password>@<staging-host>:5432/staging_recovery_verify"

pg_restore -v --no-owner --no-privileges -d "${RECOVERY_DB_URL}" "${BACKUP_FILE}"
```

#### 3. Verify Restored Data Integrity & Relations
Run inspection queries against `staging_recovery_verify` to confirm that all schemas, constraints, and tables match expectations:
```bash
psql -X -v ON_ERROR_STOP=1 "${RECOVERY_DB_URL}" -c "
SELECT 
    (SELECT COUNT(*) FROM \"Entity\") AS entities,
    (SELECT COUNT(*) FROM \"Property\") AS properties,
    (SELECT COUNT(*) FROM \"Site\") AS sites,
    (SELECT COUNT(*) FROM \"Scan\") AS scans,
    (SELECT COUNT(*) FROM \"PageVersion\") AS page_versions,
    (SELECT COUNT(*) FROM \"AssistiveMap\") AS assistive_maps;
"
```

#### 4. Controlled Service Cutover
Only after the restored database is verified by the DBA and Product Owner should application connection pools (`DATABASE_URL`) be repointed or the active database renamed during an authorized maintenance window:
```bash
# Example atomic database switch (under maintenance mode):
psql -X -v ON_ERROR_STOP=1 "${STAGING_ADMIN_URL}" -c "
  ALTER DATABASE \"<active-staging-db>\" RENAME TO \"staging_corrupted_archive\";
  ALTER DATABASE staging_recovery_verify RENAME TO \"<active-staging-db>\";
"
```
This guarantees zero accidental overwrites, preserves the corrupted state for post-mortem analysis, and ensures uninterrupted data consistency.
