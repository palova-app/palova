-- La journée de caisse : fond du matin, comptage du soir, écart constaté, signature.
--
-- ⚠️ `business_date` est une CHAÎNE `YYYY-MM-DD` au fuseau DU CLUB, jamais un timestamp UTC :
-- une clôture à 23 h 30 appartient à la journée qui s'achève. Même correctif que la fenêtre de
-- jour de `listClubReservations`, passée au fuseau du club le 2026-08-10.
--
-- ⚠️ `expected_cash` est FIGÉ à la clôture : un remboursement saisi le lendemain sur un
-- paiement de la veille ne doit pas changer l'attendu d'une journée déjà signée.
--
-- Additive et idempotente : rejouable sans risque, et n'impose rien à personne (une journée
-- non ouverte ne bloque aucun encaissement).

CREATE TABLE IF NOT EXISTS "cash_sessions" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "business_date" TEXT NOT NULL,
    "opening_float" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "counted_cash" DECIMAL(10,2),
    "expected_cash" DECIMAL(10,2),
    "note" TEXT,
    "opened_by_user_id" TEXT,
    "closed_by_user_id" TEXT,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- Une journée ne se clôt qu'une fois.
CREATE UNIQUE INDEX IF NOT EXISTS "cash_sessions_club_id_business_date_key"
    ON "cash_sessions"("club_id", "business_date");

CREATE INDEX IF NOT EXISTS "cash_sessions_club_id_closed_at_idx"
    ON "cash_sessions"("club_id", "closed_at");

DO $$
BEGIN
    ALTER TABLE "cash_sessions"
        ADD CONSTRAINT "cash_sessions_club_id_fkey"
        FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
