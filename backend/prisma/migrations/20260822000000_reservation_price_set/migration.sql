-- Le prix a-t-il été décidé ? Additif, défaut false : toutes les lignes existantes gardent
-- le repli « tarif du terrain » d'aujourd'hui, donc aucun montant ne change.
ALTER TABLE "reservations" ADD COLUMN "price_set" BOOLEAN NOT NULL DEFAULT false;
