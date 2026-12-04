-- BASIR-SCAN-CONTEXT-SEPARATION-01: Non-destructive scan context & per-property Site isolation

-- 1. Create ScanContext enum safely
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ScanContext') THEN
    CREATE TYPE "public"."ScanContext" AS ENUM ('ON_THE_FLY', 'ENTITY_PROPERTY', 'LEGACY_UNCLASSIFIED');
  END IF;
END $$;

-- 2. Add scanContext to Scan (temporarily default LEGACY_UNCLASSIFIED for conservative backfill)
ALTER TABLE "public"."Scan"
  ADD COLUMN IF NOT EXISTS "scanContext" "public"."ScanContext" NOT NULL DEFAULT 'LEGACY_UNCLASSIFIED';

-- 3. Backfill historical Scan rows conservatively without discarding any records:
--    a) Valid Entity + valid Property + verified ownership -> ENTITY_PROPERTY
UPDATE "public"."Scan" AS s
SET "scanContext" = 'ENTITY_PROPERTY'
FROM "public"."Property" AS p
WHERE s."entityId" IS NOT NULL
  AND s."propertyId" IS NOT NULL
  AND p."id" = s."propertyId"
  AND p."entityId" = s."entityId";

--    b) No Entity and no Property -> ON_THE_FLY
UPDATE "public"."Scan"
SET "scanContext" = 'ON_THE_FLY'
WHERE "entityId" IS NULL
  AND "propertyId" IS NULL;

--    c) All remaining ambiguous/partial rows (entityId without propertyId, or mismatched ownership)
--       remain 'LEGACY_UNCLASSIFIED' and are never served as verified partner maps.

-- 4. Set default for new scans to ON_THE_FLY
ALTER TABLE "public"."Scan"
  ALTER COLUMN "scanContext" SET DEFAULT 'ON_THE_FLY';

CREATE INDEX IF NOT EXISTS "Scan_scanContext_idx" ON "public"."Scan" ("scanContext");

-- 5. Allow multiple Properties across different Entities to share a domain while keeping
--    each Property's Site isolated (PostgreSQL UNIQUE permits multiple NULL propertyId rows for legacy Sites)
DROP INDEX IF EXISTS "public"."Site_domain_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Site_propertyId_key" ON "public"."Site" ("propertyId");
