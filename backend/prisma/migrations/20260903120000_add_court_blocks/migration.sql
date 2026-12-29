-- Terrains bloqués par un tournoi / une animation. Additive : les colonnes sont nullables,
-- aucune réservation existante n'est touchée.
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "tournament_id" TEXT;
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "event_id" TEXT;

CREATE INDEX IF NOT EXISTS "reservations_tournament_id_idx" ON "reservations"("tournament_id");
CREATE INDEX IF NOT EXISTS "reservations_event_id_idx" ON "reservations"("event_id");

ALTER TABLE "reservations"
  DROP CONSTRAINT IF EXISTS "reservations_tournament_id_fkey";
ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_tournament_id_fkey"
  FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reservations"
  DROP CONSTRAINT IF EXISTS "reservations_event_id_fkey";
ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "club_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
