-- AlterTable Scan: Add human-readable name (DGA-08) and WCAG versioning fields (Mission RAAWI-COMPLETE-WCAG22-02)
ALTER TABLE "public"."Scan" ADD COLUMN IF NOT EXISTS "name" TEXT;
ALTER TABLE "public"."Scan" ADD COLUMN IF NOT EXISTS "wcagVersion" TEXT NOT NULL DEFAULT '2.1';
ALTER TABLE "public"."Scan" ADD COLUMN IF NOT EXISTS "conformanceLevel" TEXT NOT NULL DEFAULT 'AA';
ALTER TABLE "public"."Scan" ADD COLUMN IF NOT EXISTS "rulesetVersion" TEXT NOT NULL DEFAULT '1.0.0';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Scan_wcagVersion_idx" ON "public"."Scan"("wcagVersion");
