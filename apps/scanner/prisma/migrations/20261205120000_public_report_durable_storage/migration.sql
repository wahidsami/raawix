-- CreateTable
CREATE TABLE "public"."PublicAssessmentReportArtifact" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requestId" UUID NOT NULL,
    "scanId" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicAssessmentReportArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicAssessmentReportArtifact_objectKey_key" ON "public"."PublicAssessmentReportArtifact"("objectKey");

-- CreateIndex
CREATE INDEX "PublicAssessmentReportArtifact_scanId_idx" ON "public"."PublicAssessmentReportArtifact"("scanId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicAssessmentReportArtifact_requestId_format_key" ON "public"."PublicAssessmentReportArtifact"("requestId", "format");

-- AddForeignKey
ALTER TABLE "public"."PublicAssessmentReportArtifact" ADD CONSTRAINT "PublicAssessmentReportArtifact_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."PublicAssessmentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
