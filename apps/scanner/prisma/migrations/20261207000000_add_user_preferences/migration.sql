-- Mission C1: Per-user operational & spoken-feedback preferences (nullable, backward-compatible)
ALTER TABLE "public"."AdminUser" ADD COLUMN IF NOT EXISTS "preferences" JSONB;
