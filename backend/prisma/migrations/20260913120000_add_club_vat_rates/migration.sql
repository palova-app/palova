-- TVA du club : un interrupteur, et des taux VERSIONNÉS par date d'effet.
--
-- ⚠️ `vat_enabled` naît à FALSE pour tout le monde, et c'est délibéré : beaucoup de clubs sont
-- des associations non assujetties. Cette migration ne doit allumer la TVA chez personne —
-- c'est le club qui coche, dans Réglages → Encaissement.
--
-- ⚠️ Les taux sont versionnés plutôt que figés sur chaque paiement, pour qu'un club qui corrige
-- son taux ne réécrive jamais la TVA des exports déjà remis à son comptable. Aucun chemin de
-- création de paiement n'est touché.
--
-- Additive et idempotente : rejouable sans risque sur une base déjà migrée.

ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "vat_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "club_vat_rates" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "club_vat_rates_pkey" PRIMARY KEY ("id")
);

-- Une seule valeur par (club, nature, date d'effet) : deux taux au même instant seraient
-- départagés au hasard, et l'export changerait d'une exécution à l'autre.
CREATE UNIQUE INDEX IF NOT EXISTS "club_vat_rates_club_id_nature_starts_at_key"
    ON "club_vat_rates"("club_id", "nature", "starts_at");

CREATE INDEX IF NOT EXISTS "club_vat_rates_club_id_nature_idx"
    ON "club_vat_rates"("club_id", "nature");

DO $$
BEGIN
    ALTER TABLE "club_vat_rates"
        ADD CONSTRAINT "club_vat_rates_club_id_fkey"
        FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
