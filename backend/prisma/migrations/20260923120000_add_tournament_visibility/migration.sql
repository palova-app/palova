-- Ce que les joueurs voient d'un tournoi, choisi par le juge-arbitre : la liste des paires et
-- le tableau, chacun OPEN | DAY_OF | NEVER.
--
-- ⚠️ Nullables et SANS défaut de colonne : null = le comportement d'avant (paires OPEN, tableau
-- DAY_OF), résolu par services/tournamentDraw/detailsVisibility.ts. Aucun UPDATE : additive et
-- idempotente.
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "pairs_visibility" TEXT;
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "draw_visibility" TEXT;
