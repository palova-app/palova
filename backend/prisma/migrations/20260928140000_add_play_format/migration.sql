-- Simple ou double, choisi à la réservation (tennis, badminton, pickleball).
-- ⚠️ NULL = règle d'avant le 2026-09-28 : aucune réservation existante ne change de capacité ni de parts.
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "play_format" TEXT;
