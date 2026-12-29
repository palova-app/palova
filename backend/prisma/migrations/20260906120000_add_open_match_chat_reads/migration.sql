CREATE TABLE "open_match_chat_reads" (
    "id" TEXT NOT NULL,
    "reservation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "last_read_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "open_match_chat_reads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "open_match_chat_reads_reservation_id_user_id_key"
    ON "open_match_chat_reads"("reservation_id", "user_id");
CREATE INDEX "open_match_chat_reads_user_id_idx" ON "open_match_chat_reads"("user_id");

ALTER TABLE "open_match_chat_reads" ADD CONSTRAINT "open_match_chat_reads_reservation_id_fkey"
    FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "open_match_chat_reads" ADD CONSTRAINT "open_match_chat_reads_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Remplissage 1 : personne ne se réveille avec 200 non-lus le jour du déploiement.
UPDATE "group_chat_members" SET "last_read_at" = now() WHERE "last_read_at" IS NULL;

-- Remplissage 2 : un curseur pour chaque lecteur déjà installé dans un fil de partie
-- (participants ∪ auteurs des fils portant au moins un message). L'id est un uuid et non un
-- cuid : la colonne est un TEXT, seule l'unicité compte, gen_random_uuid() est natif en PG 13+.
INSERT INTO "open_match_chat_reads" ("id", "reservation_id", "user_id", "last_read_at", "created_at")
SELECT gen_random_uuid()::text, x.reservation_id, x.user_id, now(), now()
FROM (
  SELECT rp."reservation_id", rp."user_id"
  FROM "reservation_participants" rp
  WHERE EXISTS (SELECT 1 FROM "open_match_messages" m WHERE m."reservation_id" = rp."reservation_id")
  UNION
  SELECT m."reservation_id", m."user_id" FROM "open_match_messages" m
) x
ON CONFLICT ("reservation_id", "user_id") DO NOTHING;
