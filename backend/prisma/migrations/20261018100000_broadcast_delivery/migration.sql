ALTER TABLE "club_broadcasts" ADD COLUMN IF NOT EXISTS "delivery" JSONB;
ALTER TABLE "club_broadcast_recipients" ADD COLUMN IF NOT EXISTS "delivery" JSONB;
