-- Canaux de contact CUMULABLES : un J/A peut accepter la messagerie ET donner son email.
-- Remplace le couple (channel, value) — un seul canal, une seule coordonnée — qui rendait
-- représentable l'état incohérent « canal téléphone + une adresse email dans le champ ».
-- Ici chaque canal porte SA coordonnée, et une coordonnée renseignée vaut case cochée.

ALTER TABLE "club_subscribers"
  DROP COLUMN IF EXISTS "referee_contact_channel",
  DROP COLUMN IF EXISTS "referee_contact_value",
  ADD COLUMN "referee_contact_messaging" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "referee_contact_phone" TEXT,
  ADD COLUMN "referee_contact_email" TEXT;

DROP TYPE IF EXISTS "RefereeContactChannel";
