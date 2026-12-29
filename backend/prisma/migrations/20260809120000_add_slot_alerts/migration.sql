CREATE TABLE "slot_alerts" (
  "id"           TEXT NOT NULL,
  "user_id"      TEXT NOT NULL,
  "club_id"      TEXT NOT NULL,
  "window_start" TIMESTAMPTZ,
  "window_end"   TIMESTAMPTZ,
  "recurring"    BOOLEAN NOT NULL DEFAULT false,
  "days_of_week" INTEGER[] NOT NULL DEFAULT '{}',
  "from_hm"      TEXT,
  "to_hm"        TEXT,
  "ends_at"      TIMESTAMPTZ,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "slot_alerts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "slot_alerts_club_id_recurring_idx" ON "slot_alerts"("club_id", "recurring");
CREATE INDEX "slot_alerts_club_id_window_end_idx" ON "slot_alerts"("club_id", "window_end");
CREATE INDEX "slot_alerts_user_id_idx" ON "slot_alerts"("user_id");

ALTER TABLE "slot_alerts" ADD CONSTRAINT "slot_alerts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "slot_alerts" ADD CONSTRAINT "slot_alerts_club_id_fkey"
  FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "slot_alert_hits" (
  "id"          TEXT NOT NULL,
  "alert_id"    TEXT NOT NULL,
  "resource_id" TEXT NOT NULL,
  "start_time"  TIMESTAMPTZ NOT NULL,
  "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "slot_alert_hits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "slot_alert_hits_alert_id_resource_id_start_time_key"
  ON "slot_alert_hits"("alert_id", "resource_id", "start_time");
CREATE INDEX "slot_alert_hits_start_time_idx" ON "slot_alert_hits"("start_time");

ALTER TABLE "slot_alert_hits" ADD CONSTRAINT "slot_alert_hits_alert_id_fkey"
  FOREIGN KEY ("alert_id") REFERENCES "slot_alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "slot_alert_hits" ADD CONSTRAINT "slot_alert_hits_resource_id_fkey"
  FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
