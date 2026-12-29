-- Historique immuable des pages legales du club (Lot C, conformite legale v2).
-- Dedup par hash de contenu : republier le meme texte ne cree pas une nouvelle ligne.
CREATE TABLE IF NOT EXISTS "club_page_revisions" (
  "id" TEXT NOT NULL,
  "club_id" TEXT NOT NULL,
  "kind" "ClubPageKind" NOT NULL,
  "body_markdown" TEXT NOT NULL,
  "source" "ClubPageSource" NOT NULL,
  "content_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_id" TEXT,
  CONSTRAINT "club_page_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "club_page_revisions_club_id_fkey" FOREIGN KEY ("club_id")
    REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "club_page_revisions_club_id_kind_content_hash_key"
  ON "club_page_revisions"("club_id", "kind", "content_hash");
CREATE INDEX IF NOT EXISTS "club_page_revisions_club_id_kind_created_at_idx"
  ON "club_page_revisions"("club_id", "kind", "created_at");
