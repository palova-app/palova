-- Sourdine d'un groupe de discussion (tournoi/event).
-- Additif et nullable : NULL = pas en sourdine, comportement d'avant pour toutes les lignes.
ALTER TABLE "group_chat_members" ADD COLUMN "muted_at" TIMESTAMP(3);
