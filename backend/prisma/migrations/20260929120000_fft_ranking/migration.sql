-- Classement FFT de padel, lot 1. Additive et idempotente : aucune table existante n'est touchée.
DO $$ BEGIN
  CREATE TYPE "FftLinkSource" AS ENUM ('PLAYER', 'CLUB');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "fft_ranking_imports" (
  "id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "sex" "Sex" NOT NULL,
  "row_count" INTEGER NOT NULL,
  "published_at" DATE NOT NULL,
  "published_official" BOOLEAN NOT NULL,
  "fft_exported_at" DATE,
  "source_label" TEXT NOT NULL,
  "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMP(3),
  "imported_by_user_id" TEXT,
  CONSTRAINT "fft_ranking_imports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "fft_ranking_imports_month_sex_key" ON "fft_ranking_imports"("month", "sex");

CREATE TABLE IF NOT EXISTS "fft_ranking_entries" (
  "id" TEXT NOT NULL,
  "import_id" TEXT NOT NULL,
  "rank" INTEGER NOT NULL,
  "last_name" TEXT NOT NULL,
  "first_name" TEXT NOT NULL,
  "name_key" TEXT NOT NULL,
  "nationality" TEXT NOT NULL,
  "league" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "evolution" TEXT NOT NULL,
  "tournaments" INTEGER NOT NULL,
  "license" TEXT,
  CONSTRAINT "fft_ranking_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fft_ranking_entries_import_id_fkey" FOREIGN KEY ("import_id")
    REFERENCES "fft_ranking_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "fft_ranking_entries_import_id_name_key_idx" ON "fft_ranking_entries"("import_id", "name_key");

CREATE TABLE IF NOT EXISTS "fft_player_links" (
  "user_id" TEXT NOT NULL,
  "sex" "Sex" NOT NULL,
  "name_key" TEXT NOT NULL,
  "league" TEXT NOT NULL,
  "confirmed_by" "FftLinkSource" NOT NULL,
  "confirmed_by_user_id" TEXT NOT NULL,
  "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "license" TEXT,
  CONSTRAINT "fft_player_links_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "fft_player_links_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "fft_candidate_rejections" (
  "user_id" TEXT NOT NULL,
  "name_key" TEXT NOT NULL,
  "league" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fft_candidate_rejections_pkey" PRIMARY KEY ("user_id", "name_key", "league"),
  CONSTRAINT "fft_candidate_rejections_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "fft_ranking_fetches" (
  "id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "sex" "Sex" NOT NULL,
  "url" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fft_ranking_fetches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "fft_ranking_fetches_created_at_idx" ON "fft_ranking_fetches"("created_at");

CREATE TABLE IF NOT EXISTS "fft_ranking_alerts" (
  "month" TEXT NOT NULL,
  "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fft_ranking_alerts_pkey" PRIMARY KEY ("month")
);
