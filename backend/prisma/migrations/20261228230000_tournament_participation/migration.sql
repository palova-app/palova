-- Confirmation de participation à un tournoi (« vous venez toujours ? », J-6 puis J-3).
--   tournaments.ask_participation : null = oui (défaut), false = le juge-arbitre ne la demande pas
--   participation_answer          : CONFIRMED | DECLINED ; null = pas de réponse. Vaut pour la paire.
-- Additive et idempotente, aucun UPDATE.
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "ask_participation" BOOLEAN;
ALTER TABLE "tournament_registrations" ADD COLUMN IF NOT EXISTS "participation_answer" TEXT;
ALTER TABLE "tournament_registrations" ADD COLUMN IF NOT EXISTS "participation_answered_at" TIMESTAMPTZ;
