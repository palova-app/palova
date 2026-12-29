-- La fiche de joueur s'ouvre à tout joueur Palova connecté (décision d'Emil, 2026-08-10) :
-- on cherche avec qui jouer, et c'est le plus souvent hors de son propre club — une partie
-- ouverte d'un club voisin est exactement le moment où savoir avec qui l'on va jouer compte.
--
-- ⚠️ La base légale annoncée dans la politique de confidentialité passe du CONSENTEMENT à
-- l'INTÉRÊT LÉGITIME : ouvrir par défaut interdit de parler de consentement, qui suppose un
-- acte positif. Ce qui rend le défaut tenable, c'est le droit d'opposition (RGPD art. 21) —
-- donc le réglage « personne » doit rester accessible en un clic, et la fiche rester hors
-- des moteurs de recherche et inaccessible sans compte.
--
-- ⚠️ Fenêtre de tir assumée, la MÊME qu'au 2026-08-09 : la base est quasi vide et aucun club
-- pilote n'est entré. Rebasculer des comptes existants de fermé vers ouvert est le geste le
-- plus scruté en matière de confidentialité — NE PAS LE REJOUER plus tard, et informer les
-- joueurs concernés au déploiement (le bump de LEGAL_VERSIONS.PRIVACY s'en charge en
-- affichant « Nos conditions ont évolué »).
ALTER TABLE "users" ALTER COLUMN "stats_visibility" SET DEFAULT 'PALOVA';
UPDATE "users" SET "stats_visibility" = 'PALOVA' WHERE "stats_visibility" IN ('NOBODY', 'CLUB_MEMBERS');
