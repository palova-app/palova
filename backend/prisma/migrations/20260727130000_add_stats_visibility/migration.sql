-- Visibilité des stats/historique de matchs d'un joueur pour les AUTRES joueurs (opt-in strict).
DO $$ BEGIN
  CREATE TYPE "StatsVisibility" AS ENUM ('NOBODY', 'FRIENDS', 'CLUB_MEMBERS', 'PALOVA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "stats_visibility" "StatsVisibility" NOT NULL DEFAULT 'NOBODY';
