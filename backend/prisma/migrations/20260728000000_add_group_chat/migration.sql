CREATE TABLE "group_chats" (
  "id" TEXT NOT NULL,
  "tournament_id" TEXT,
  "event_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMP(3),
  "closed_by_id" TEXT,
  CONSTRAINT "group_chats_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "group_chats_tournament_id_key" ON "group_chats"("tournament_id");
CREATE UNIQUE INDEX "group_chats_event_id_key" ON "group_chats"("event_id");
ALTER TABLE "group_chats" ADD CONSTRAINT "group_chats_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_chats" ADD CONSTRAINT "group_chats_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "club_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_chats" ADD CONSTRAINT "group_chats_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "group_chat_members" (
  "id" TEXT NOT NULL,
  "group_chat_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "last_read_at" TIMESTAMP(3),
  "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "group_chat_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "group_chat_members_group_chat_id_user_id_key" ON "group_chat_members"("group_chat_id", "user_id");
CREATE INDEX "group_chat_members_user_id_idx" ON "group_chat_members"("user_id");
ALTER TABLE "group_chat_members" ADD CONSTRAINT "group_chat_members_group_chat_id_fkey" FOREIGN KEY ("group_chat_id") REFERENCES "group_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_chat_members" ADD CONSTRAINT "group_chat_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "group_chat_messages" (
  "id" TEXT NOT NULL,
  "group_chat_id" TEXT NOT NULL,
  "author_id" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "image_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "edited_at" TIMESTAMP(3),
  "deleted_at" TIMESTAMP(3),
  "deleted_by_id" TEXT,
  CONSTRAINT "group_chat_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "group_chat_messages_group_chat_id_created_at_idx" ON "group_chat_messages"("group_chat_id", "created_at");
ALTER TABLE "group_chat_messages" ADD CONSTRAINT "group_chat_messages_group_chat_id_fkey" FOREIGN KEY ("group_chat_id") REFERENCES "group_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_chat_messages" ADD CONSTRAINT "group_chat_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tournaments" ADD COLUMN "group_chat_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "club_events" ADD COLUMN "group_chat_enabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "message_reports" ADD COLUMN "group_chat_message_id" TEXT;
CREATE UNIQUE INDEX "message_reports_group_chat_message_id_reporter_id_key" ON "message_reports"("group_chat_message_id", "reporter_id");
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_group_chat_message_id_fkey" FOREIGN KEY ("group_chat_message_id") REFERENCES "group_chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
