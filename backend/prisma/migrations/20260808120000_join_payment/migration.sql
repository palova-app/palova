-- Tenue de place d'un joueur qui règle en ligne au moment de rejoindre.
ALTER TABLE "reservation_participants"
  ADD COLUMN IF NOT EXISTS "payment_status" "RegistrationPaymentStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "payment_deadline" TIMESTAMP(3);

-- Politique de remboursement quand un joueur quitte une partie qu'il a payée.
DO $$ BEGIN
  CREATE TYPE "MatchLeaveRefund" AS ENUM ('ALWAYS', 'WITHIN_CUTOFF');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "clubs"
  ADD COLUMN IF NOT EXISTS "match_leave_refund" "MatchLeaveRefund" NOT NULL DEFAULT 'ALWAYS';

-- Les tenues de place expirées sont balayées par le job de nettoyage : il les cherche par
-- (statut, échéance), d'où l'index partiel.
CREATE INDEX IF NOT EXISTS "reservation_participants_payment_deadline_idx"
  ON "reservation_participants" ("payment_deadline")
  WHERE "payment_status" = 'DUE';
