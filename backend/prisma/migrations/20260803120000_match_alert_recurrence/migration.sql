ALTER TABLE "match_alerts"
  ALTER COLUMN "window_start" DROP NOT NULL,
  ALTER COLUMN "window_end" DROP NOT NULL,
  ADD COLUMN "recurring" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "days_of_week" INTEGER[] NOT NULL DEFAULT '{}',
  ADD COLUMN "from_hm" TEXT,
  ADD COLUMN "to_hm" TEXT,
  ADD COLUMN "ends_at" TIMESTAMPTZ;

CREATE INDEX "match_alerts_club_id_recurring_idx" ON "match_alerts"("club_id", "recurring");
