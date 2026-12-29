-- Suivi de campagne : distinguer un CLUB qui regarde d'un antivirus de messagerie, et relancer.
--
-- ⚠️ Le compteur `visit_count` existant ne prouve aucune présence humaine : les passerelles de
-- sécurité (Safe Links, Proofpoint, Barracuda) suivent tous les liens d'un mail entrant. Les six
-- « visites » de clubs reçues entre le 19 et le 21/08/2026 sont toutes tombées en moins de 71
-- secondes après l'envoi — aucune n'était un humain. `human_visit_count` est incrémenté par du
-- JavaScript exécuté quelques secondes après l'affichage, ce qu'un scanner ne fait pas.
--
-- ⚠️ Purement additif, valeurs par défaut posées : aucune ligne existante ne change de sens.
-- Les 47 prospects déjà écrits repartent donc à 0 vue humaine, ce qui est exact — on n'en a
-- jamais mesuré une seule.
ALTER TABLE "prospect_clubs" ADD COLUMN "last_user_agent" TEXT;
ALTER TABLE "prospect_clubs" ADD COLUMN "human_visit_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "prospect_clubs" ADD COLUMN "first_human_visit_at" TIMESTAMP(3);
ALTER TABLE "prospect_clubs" ADD COLUMN "last_human_visit_at" TIMESTAMP(3);

-- Relance : une seule par prospect, et c'est cette colonne — pas un statut — qui l'assure.
ALTER TABLE "prospect_clubs" ADD COLUMN "follow_up_at" TIMESTAMP(3);
