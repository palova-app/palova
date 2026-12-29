ALTER TABLE "club_faq_items" ADD COLUMN "socle_id" TEXT;
CREATE UNIQUE INDEX "club_faq_items_club_id_socle_id_key" ON "club_faq_items"("club_id", "socle_id");
