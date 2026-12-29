CREATE TYPE "ScoreFormat" AS ENUM ('BEST_OF_3', 'BEST_OF_3_SUPER_TB', 'BEST_OF_3_TB', 'SINGLE_SET_9');

ALTER TABLE "tournaments"
  ADD COLUMN "score_format" "ScoreFormat" NOT NULL DEFAULT 'BEST_OF_3_SUPER_TB';

ALTER TABLE "tournament_registrations"
  ADD COLUMN "captain_rank_points" INTEGER,
  ADD COLUMN "partner_rank_points" INTEGER;

ALTER TABLE "tournament_matches"
  ADD COLUMN "court_label" TEXT,
  ADD COLUMN "started_at" TIMESTAMPTZ;
