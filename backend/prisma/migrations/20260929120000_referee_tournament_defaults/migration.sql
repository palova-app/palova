-- Réglages par défaut du juge-arbitre (recopiés sur chaque tournoi à sa désignation) + deux
-- réglages de tournoi : afficher les classements/poids, groupe de discussion en annonces.
-- Additive et idempotente : colonnes nullables SANS défaut (les défauts vivent dans le code),
-- aucun tournoi existant ne change d'affichage.
ALTER TABLE "club_subscribers" ADD COLUMN IF NOT EXISTS "referee_tournament_defaults" JSONB;
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "show_rank_points" BOOLEAN;
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "group_chat_announce_only" BOOLEAN;
