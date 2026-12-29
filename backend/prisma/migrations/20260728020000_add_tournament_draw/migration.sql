-- Moteur de tableaux TMC (Monrad routé complet). ADDITIF uniquement.
CREATE TYPE "DrawStatus" AS ENUM ('NONE', 'COMPOSING', 'RUNNING', 'COMPLETED');

ALTER TABLE "tournaments"
  ADD COLUMN "draw_status" "DrawStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "draw_config" JSONB;

ALTER TABLE "tournament_registrations" ADD COLUMN "seed_weight" INTEGER;

CREATE TABLE "tournament_matches" (
  "id"                     TEXT NOT NULL,
  "tournament_id"          TEXT NOT NULL,
  "round"                  INTEGER NOT NULL,
  "position"               INTEGER NOT NULL,
  "label"                  TEXT NOT NULL,
  "bracket_from"           INTEGER NOT NULL,
  "bracket_to"             INTEGER NOT NULL,
  "team_a_registration_id" TEXT,
  "team_b_registration_id" TEXT,
  "team_a_bye"             BOOLEAN NOT NULL DEFAULT false,
  "team_b_bye"             BOOLEAN NOT NULL DEFAULT false,
  "winner_to_match_id"     TEXT,
  "winner_to_slot"         INTEGER,
  "loser_to_match_id"      TEXT,
  "loser_to_slot"          INTEGER,
  "winner_rank"            INTEGER,
  "loser_rank"             INTEGER,
  "sets"                   JSONB,
  "winner"                 INTEGER,
  "forfeit_team"           INTEGER,
  "played_at"              TIMESTAMPTZ,
  "created_at"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"             TIMESTAMP(3) NOT NULL,

  CONSTRAINT "tournament_matches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tournament_matches_tournament_id_round_position_key"
  ON "tournament_matches"("tournament_id", "round", "position");
CREATE INDEX "tournament_matches_team_a_registration_id_idx"
  ON "tournament_matches"("team_a_registration_id");
CREATE INDEX "tournament_matches_team_b_registration_id_idx"
  ON "tournament_matches"("team_b_registration_id");

ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_tournament_id_fkey"
  FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_team_a_registration_id_fkey"
  FOREIGN KEY ("team_a_registration_id") REFERENCES "tournament_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_team_b_registration_id_fkey"
  FOREIGN KEY ("team_b_registration_id") REFERENCES "tournament_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
