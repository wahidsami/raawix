-- BASIR-RESEND-IDEMPOTENCY-REPAIR-01: Non-destructive Resend idempotency, encrypted download token & reconciliation state

ALTER TYPE "public"."EmailDeliveryStatus" ADD VALUE IF NOT EXISTS 'RECONCILIATION_REQUIRED';

ALTER TABLE "public"."PublicAssessmentRequest"
  ADD COLUMN IF NOT EXISTS "downloadTokenEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "emailIdempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "emailIdempotencyCreatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "emailDeliveryAttempt" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "PublicAssessmentRequest_emailIdempotencyKey_key"
  ON "public"."PublicAssessmentRequest" ("emailIdempotencyKey");
