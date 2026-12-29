-- Les réactions emoji quittent la seule messagerie privée : elles peuvent désormais porter sur
-- un message de chat de PARTIE ou de GROUPE d'épreuve. Exactement une des trois FK est posée,
-- même motif que `message_reports` (et que `payments`).
--
-- ⚠️ Strictement ADDITIVE : `message_id` devient nullable (un desserrage, jamais un
-- resserrage) et les lignes existantes le portent toujours — aucune réaction déjà posée ne
-- change de sens.

ALTER TABLE "message_reactions" ALTER COLUMN "message_id" DROP NOT NULL;

ALTER TABLE "message_reactions"
  ADD COLUMN IF NOT EXISTS "open_match_message_id" TEXT,
  ADD COLUMN IF NOT EXISTS "group_chat_message_id" TEXT;

-- Une réaction par (message, personne, emoji). En Postgres deux NULL ne se heurtent jamais :
-- l'index d'un fil n'entrave donc pas les lignes des deux autres.
CREATE UNIQUE INDEX IF NOT EXISTS "message_reactions_open_match_message_id_user_id_emoji_key"
  ON "message_reactions"("open_match_message_id", "user_id", "emoji");
CREATE UNIQUE INDEX IF NOT EXISTS "message_reactions_group_chat_message_id_user_id_emoji_key"
  ON "message_reactions"("group_chat_message_id", "user_id", "emoji");

DO $$ BEGIN
  ALTER TABLE "message_reactions"
    ADD CONSTRAINT "message_reactions_open_match_message_id_fkey"
    FOREIGN KEY ("open_match_message_id") REFERENCES "open_match_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "message_reactions"
    ADD CONSTRAINT "message_reactions_group_chat_message_id_fkey"
    FOREIGN KEY ("group_chat_message_id") REFERENCES "group_chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
