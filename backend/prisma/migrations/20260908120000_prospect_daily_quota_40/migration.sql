-- Plafond d'envois de prospection porté de 20 à 40 par jour (décision d'Emil, 2026-09-08).
--
-- Deux gestes, et il FAUT les deux : le défaut de colonne ne vaut que pour une base neuve,
-- alors que la ligne de campagne existe déjà en production (id fixe `campaign`) et porte
-- encore 20. Poser le seul défaut aurait laissé la prod à 20 sans que rien ne le dise.
ALTER TABLE "prospect_campaign" ALTER COLUMN "daily_quota" SET DEFAULT 40;

-- ⚠️ `WHERE daily_quota = 20` : on ne remonte que les lignes restées à l'ANCIEN défaut. Sans
-- ce garde, une valeur réglée à la main (un palier de montée en charge, un bridage volontaire
-- après un rejet) serait écrasée par la migration, en silence.
UPDATE "prospect_campaign" SET "daily_quota" = 40 WHERE "daily_quota" = 20;
