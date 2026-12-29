-- Club de démonstration préparé à l'enseigne d'un club prospect.
-- Aucune contrainte de clé étrangère : le club se purge indépendamment du prospect
-- (un Restrict ferait échouer la purge, un Cascade emporterait la ligne de prospection).
ALTER TABLE "prospect_clubs" ADD COLUMN "demo_club_id" TEXT;
