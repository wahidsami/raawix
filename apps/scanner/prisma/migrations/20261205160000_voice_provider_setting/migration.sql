-- AlterTable
ALTER TABLE "public"."scanner_settings" ADD COLUMN IF NOT EXISTS "ttsProvider" TEXT NOT NULL DEFAULT 'CURRENT';
