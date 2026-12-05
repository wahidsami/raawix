-- CreateTable
CREATE TABLE "public"."PublicAssessmentEvidenceArtifact" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requestId" UUID,
    "scanId" TEXT NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicAssessmentEvidenceArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicAssessmentEvidenceArtifact_objectKey_key" ON "public"."PublicAssessmentEvidenceArtifact"("objectKey");

-- CreateIndex
CREATE INDEX "PublicAssessmentEvidenceArtifact_requestId_idx" ON "public"."PublicAssessmentEvidenceArtifact"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicAssessmentEvidenceArtifact_scanId_pageNumber_key" ON "public"."PublicAssessmentEvidenceArtifact"("scanId", "pageNumber");

-- AddForeignKey
ALTER TABLE "public"."PublicAssessmentEvidenceArtifact" ADD CONSTRAINT "PublicAssessmentEvidenceArtifact_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."PublicAssessmentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
