-- BASIR-PUBLIC-ASSESSMENT-PORTAL-01: Non-destructive Public Assessment Portal & ScanOrigin

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ScanOrigin') THEN
    CREATE TYPE "public"."ScanOrigin" AS ENUM ('USER_DASHBOARD', 'API_LEGACY', 'PUBLIC_ASSESSMENT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PublicAssessmentStatus') THEN
    CREATE TYPE "public"."PublicAssessmentStatus" AS ENUM (
      'RECEIVED', 'QUEUED', 'SCANNING', 'GENERATING_REPORTS', 'READY_TO_SEND', 'DELIVERED', 'FAILED'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReportArtifactStatus') THEN
    CREATE TYPE "public"."ReportArtifactStatus" AS ENUM ('PENDING', 'GENERATING', 'READY', 'FAILED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EmailDeliveryStatus') THEN
    CREATE TYPE "public"."EmailDeliveryStatus" AS ENUM (
      'PENDING', 'SENDING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'BOUNCED', 'RETRY_REQUESTED'
    );
  END IF;
END $$;

ALTER TABLE "public"."Scan"
  ADD COLUMN IF NOT EXISTS "scanOrigin" "public"."ScanOrigin" NOT NULL DEFAULT 'USER_DASHBOARD';

CREATE INDEX IF NOT EXISTS "Scan_scanOrigin_idx" ON "public"."Scan" ("scanOrigin");

CREATE TABLE IF NOT EXISTS "public"."PublicAssessmentRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestCode" TEXT NOT NULL,
  "downloadTokenHash" TEXT,
  "downloadTokenExpiresAt" TIMESTAMP(3),
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "organization" TEXT,
  "websiteUrl" TEXT NOT NULL,
  "canonicalUrl" TEXT NOT NULL,
  "hostname" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "consentAccepted" BOOLEAN NOT NULL,
  "consentAcceptedAt" TIMESTAMP(3) NOT NULL,
  "consentVersion" TEXT NOT NULL DEFAULT '1.0',
  "idempotencyKey" TEXT,
  "requestStatus" "public"."PublicAssessmentStatus" NOT NULL DEFAULT 'RECEIVED',
  "scanId" TEXT,
  "pdfStatus" "public"."ReportArtifactStatus" NOT NULL DEFAULT 'PENDING',
  "pdfPath" TEXT,
  "pdfSizeBytes" INTEGER,
  "pdfGeneratedAt" TIMESTAMP(3),
  "pdfError" TEXT,
  "excelStatus" "public"."ReportArtifactStatus" NOT NULL DEFAULT 'PENDING',
  "excelPath" TEXT,
  "excelSizeBytes" INTEGER,
  "excelGeneratedAt" TIMESTAMP(3),
  "excelError" TEXT,
  "emailStatus" "public"."EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "resendMessageId" TEXT,
  "emailSentAt" TIMESTAMP(3),
  "emailDeliveredAt" TIMESTAMP(3),
  "emailFailedAt" TIMESTAMP(3),
  "emailError" TEXT,
  "resendAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastResendAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "submitterIpHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PublicAssessmentRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PublicAssessmentRequest_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "public"."Scan"("scanId") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PublicAssessmentRequest_requestCode_key" ON "public"."PublicAssessmentRequest" ("requestCode");
CREATE UNIQUE INDEX IF NOT EXISTS "PublicAssessmentRequest_downloadTokenHash_key" ON "public"."PublicAssessmentRequest" ("downloadTokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "PublicAssessmentRequest_idempotencyKey_key" ON "public"."PublicAssessmentRequest" ("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "PublicAssessmentRequest_scanId_key" ON "public"."PublicAssessmentRequest" ("scanId");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_email_idx" ON "public"."PublicAssessmentRequest" ("email");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_hostname_idx" ON "public"."PublicAssessmentRequest" ("hostname");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_requestStatus_idx" ON "public"."PublicAssessmentRequest" ("requestStatus");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_emailStatus_idx" ON "public"."PublicAssessmentRequest" ("emailStatus");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_createdAt_idx" ON "public"."PublicAssessmentRequest" ("createdAt");
CREATE INDEX IF NOT EXISTS "PublicAssessmentRequest_resendMessageId_idx" ON "public"."PublicAssessmentRequest" ("resendMessageId");

CREATE TABLE IF NOT EXISTS "public"."PublicAssessmentAuditEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestId" UUID NOT NULL,
  "eventType" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorId" TEXT,
  "actorLabel" TEXT NOT NULL,
  "detailsJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublicAssessmentAuditEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PublicAssessmentAuditEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."PublicAssessmentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PublicAssessmentAuditEvent_requestId_createdAt_idx" ON "public"."PublicAssessmentAuditEvent" ("requestId", "createdAt");
CREATE INDEX IF NOT EXISTS "PublicAssessmentAuditEvent_eventType_idx" ON "public"."PublicAssessmentAuditEvent" ("eventType");
