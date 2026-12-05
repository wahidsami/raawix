-- Additive migration: ReportEvidenceAccess for revocable, report-scoped Evidence Viewer links
CREATE TABLE IF NOT EXISTS "public"."ReportEvidenceAccess" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tokenHash" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "scanContext" "public"."ScanContext" NOT NULL DEFAULT 'ON_THE_FLY',
    "entityId" UUID,
    "propertyId" UUID,
    "publicRequestId" UUID,
    "reportProfile" TEXT NOT NULL DEFAULT 'executive',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportEvidenceAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReportEvidenceAccess_tokenHash_key" ON "public"."ReportEvidenceAccess"("tokenHash");
CREATE INDEX IF NOT EXISTS "ReportEvidenceAccess_scanId_idx" ON "public"."ReportEvidenceAccess"("scanId");
CREATE INDEX IF NOT EXISTS "ReportEvidenceAccess_entityId_propertyId_idx" ON "public"."ReportEvidenceAccess"("entityId", "propertyId");
CREATE INDEX IF NOT EXISTS "ReportEvidenceAccess_publicRequestId_idx" ON "public"."ReportEvidenceAccess"("publicRequestId");
CREATE INDEX IF NOT EXISTS "ReportEvidenceAccess_expiresAt_idx" ON "public"."ReportEvidenceAccess"("expiresAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ReportEvidenceAccess_scanId_fkey'
    ) THEN
        ALTER TABLE "public"."ReportEvidenceAccess"
        ADD CONSTRAINT "ReportEvidenceAccess_scanId_fkey"
        FOREIGN KEY ("scanId") REFERENCES "public"."Scan"("scanId")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
