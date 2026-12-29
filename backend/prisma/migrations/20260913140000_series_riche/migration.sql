-- Série récurrente RICHE : fréquences, jours multiples, fin par nombre — et la « location fixe
-- à l'année » (titulaire, prix, note reportés sur chaque séance).
--
-- ⚠️ Strictement ADDITIVE : rien n'est supprimé ni resserré. Les séries existantes gardent leur
-- comportement — `freq = WEEKLY`, `price_set = false` (donc le repli tarif continue de jouer).

DO $$ BEGIN
  CREATE TYPE "SeriesFreq" AS ENUM ('DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "reservation_series"
  ADD COLUMN IF NOT EXISTS "freq"        "SeriesFreq"   NOT NULL DEFAULT 'WEEKLY',
  ADD COLUMN IF NOT EXISTS "weekdays"    INTEGER[]      NOT NULL DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN IF NOT EXISTS "end_count"   INTEGER,
  ADD COLUMN IF NOT EXISTS "user_id"     TEXT,
  ADD COLUMN IF NOT EXISTS "total_price" DECIMAL(10,2)  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "price_set"   BOOLEAN        NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "notes"       TEXT;

-- ⚠️ Sans ce report, chaque série DÉJÀ posée devient une série sans aucun jour coché : le moteur
-- d'occurrences la refuserait (VALIDATION_ERROR) au premier recalcul, en silence.
UPDATE "reservation_series" SET "weekdays" = ARRAY["weekday"] WHERE cardinality("weekdays") = 0;

CREATE INDEX IF NOT EXISTS "reservation_series_user_id_idx" ON "reservation_series"("user_id");

DO $$ BEGIN
  ALTER TABLE "reservation_series"
    ADD CONSTRAINT "reservation_series_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
