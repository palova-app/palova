-- Série de blocage de terrain d'une animation récurrente (une par terrain coché, toutes
-- reliées à la même ClubEventSeries). Additive : nullable, aucune ligne existante touchée.
ALTER TABLE "reservation_series" ADD COLUMN IF NOT EXISTS "event_series_id" TEXT;

CREATE INDEX IF NOT EXISTS "reservation_series_event_series_id_idx" ON "reservation_series"("event_series_id");

ALTER TABLE "reservation_series"
  DROP CONSTRAINT IF EXISTS "reservation_series_event_series_id_fkey";
ALTER TABLE "reservation_series"
  ADD CONSTRAINT "reservation_series_event_series_id_fkey"
  FOREIGN KEY ("event_series_id") REFERENCES "club_event_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;
