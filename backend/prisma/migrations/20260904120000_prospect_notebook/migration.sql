-- Le carnet de prospection : un nom, un téléphone, une date de rappel.
--
-- ⚠️ Au 04/09/2026 la campagne compte 49 lettres, 20 relances et 0 réponse, presque toutes
-- tombées dans une boîte partagée (`contact@`, `accueil@`, un `@fft.fr`). Un club n'est pas une
-- adresse : la seule sortie est de nommer un interlocuteur, et jusqu'ici rien dans le produit
-- ne savait où le ranger. La colonne `note` existait déjà mais n'était affichée nulle part.
--
-- ⚠️ Purement additif et entièrement nullable : aucune ligne existante ne change de sens, et
-- l'import à trois colonnes (Club;Email;Ville) continue de fonctionner à l'identique.
ALTER TABLE "prospect_clubs" ADD COLUMN "contact_name" TEXT;
ALTER TABLE "prospect_clubs" ADD COLUMN "contact_phone" TEXT;

-- « À rappeler le… ». Une date seule, pas un statut : un rappel dépassé doit rester visible et
-- réclamer, là où un statut se serait perdu au premier changement de main.
ALTER TABLE "prospect_clubs" ADD COLUMN "callback_at" TIMESTAMP(3);
