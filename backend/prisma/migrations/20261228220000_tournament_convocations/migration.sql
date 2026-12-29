-- Convocations de tournoi : l'heure du premier match de chaque paire.
--   convocation_at       = l'heure posée par le juge-arbitre (brouillon, jamais montrée aux joueurs)
--   convocation_sent_for = l'heure réellement annoncée aux joueurs ; null = pas (ou plus) prévenus
-- Additive et idempotente, aucun UPDATE : un tournoi existant n'a simplement pas de convocation.
ALTER TABLE "tournament_registrations" ADD COLUMN IF NOT EXISTS "convocation_at" TIMESTAMPTZ;
ALTER TABLE "tournament_registrations" ADD COLUMN IF NOT EXISTS "convocation_sent_for" TIMESTAMPTZ;
