-- Le rejeu complet d'un sport (`recomputeSportRatings`) lit TOUT l'historique du sport, tous
-- clubs confondus, trié par date de jeu — l'index par club ne l'aidait pas. Il tourne dans une
-- transaction Serializable de 5 s, à chaque annulation de match ET à ~16 % des confirmations
-- (remise en ordre), et c'est le SEUL chemin de réparation d'un niveau abîmé : le laisser
-- balayer la table entière est ce qui le fera expirer le jour où l'historique sera fourni.
--
-- Purement additive. Pas de CONCURRENTLY : `prisma migrate deploy` joue chaque migration dans
-- une transaction, ce qui l'interdit.
CREATE INDEX IF NOT EXISTS "matches_sport_id_status_played_at_idx"
  ON "matches" ("sport_id", "status", "played_at");
