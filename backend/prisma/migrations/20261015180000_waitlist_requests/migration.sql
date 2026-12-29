ALTER TABLE "clubs" ADD COLUMN "waitlist_policy" JSONB;
CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING','OFFERED','AVAILABLE','CONFIRMED','EXPIRED','CANCELLED');
CREATE TABLE "waitlist_requests" (
 "id" TEXT PRIMARY KEY, "club_id" TEXT NOT NULL REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "match_id" TEXT REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "sport_key" TEXT NOT NULL, "resource_ids" TEXT[] NOT NULL DEFAULT '{}',
 "start_time" TIMESTAMP(3) NOT NULL, "end_time" TIMESTAMP(3) NOT NULL,
 "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING', "active_key" TEXT,
 "automatic_until" TIMESTAMP(3), "consent_at" TIMESTAMP(3), "max_price_cents" INTEGER,
 "offer_expires_at" TIMESTAMP(3), "offered_resource_id" TEXT, "opportunity_key" TEXT,
 "last_error" TEXT, "notified_at" TIMESTAMP(3),
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "waitlist_valid_interval" CHECK ("end_time" > "start_time"),
 CONSTRAINT "waitlist_automatic_consent" CHECK ("automatic_until" IS NULL OR ("consent_at" IS NOT NULL AND "max_price_cents" IS NOT NULL AND "max_price_cents" >= 0 AND "match_id" IS NULL))
);
CREATE UNIQUE INDEX "waitlist_requests_active_key_key" ON "waitlist_requests"("active_key");
CREATE INDEX "waitlist_requests_club_id_status_start_time_idx" ON "waitlist_requests"("club_id","status","start_time");
CREATE INDEX "waitlist_requests_user_id_club_id_created_at_idx" ON "waitlist_requests"("user_id","club_id","created_at");
CREATE INDEX "waitlist_requests_match_id_status_offer_expires_at_idx" ON "waitlist_requests"("match_id","status","offer_expires_at");
ALTER TABLE "reservations" ADD COLUMN "waitlist_request_id" TEXT REFERENCES "waitlist_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "reservations_waitlist_request_id_key" ON "reservations"("waitlist_request_id");
CREATE TABLE "waitlist_opportunities" (
 "key" TEXT PRIMARY KEY, "club_id" TEXT NOT NULL REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "priority_until" TIMESTAMP(3) NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "waitlist_opportunities_club_id_priority_until_idx" ON "waitlist_opportunities"("club_id","priority_until");
