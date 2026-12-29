-- AlterTable : facette organisateur d'events (miroir de is_referee)
ALTER TABLE "club_subscribers" ADD COLUMN "is_organizer" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable : organisateur désigné d'un event et d'une série
ALTER TABLE "club_events" ADD COLUMN "organizer_user_id" TEXT;
ALTER TABLE "club_event_series" ADD COLUMN "organizer_user_id" TEXT;

-- CreateIndex
CREATE INDEX "club_events_organizer_user_id_idx" ON "club_events"("organizer_user_id");

-- AddForeignKey
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_organizer_user_id_fkey"
  FOREIGN KEY ("organizer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "club_event_series" ADD CONSTRAINT "club_event_series_organizer_user_id_fkey"
  FOREIGN KEY ("organizer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
