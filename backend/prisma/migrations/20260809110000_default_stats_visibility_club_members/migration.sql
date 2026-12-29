-- Les statistiques ne sont plus cachées par défaut (décision d'Emil, 2026-08-09) — renverse
-- l'opt-in strict du 2026-07-27. Fenêtre de tir assumée : base quasi vide, aucun club pilote
-- entré ; NE PAS REJOUER cette bascule plus tard (cf. spec 2026-08-09 §6.2).
ALTER TABLE "users" ALTER COLUMN "stats_visibility" SET DEFAULT 'CLUB_MEMBERS';
UPDATE "users" SET "stats_visibility" = 'CLUB_MEMBERS' WHERE "stats_visibility" = 'NOBODY';
