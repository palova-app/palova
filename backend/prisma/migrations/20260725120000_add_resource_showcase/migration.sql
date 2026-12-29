-- Fiche vitrine d'un terrain : photo, description, partenaire (spec
-- 2026-07-25-fiche-terrain-photo-partenaire-design.md). Additif pur.
ALTER TABLE "resources" ADD COLUMN IF NOT EXISTS "photo_url" TEXT;
ALTER TABLE "resources" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "resources" ADD COLUMN IF NOT EXISTS "sponsor_id" TEXT;

CREATE INDEX IF NOT EXISTS "resources_sponsor_id_idx" ON "resources"("sponsor_id");

DO $$ BEGIN
  ALTER TABLE "resources"
    ADD CONSTRAINT "resources_sponsor_id_fkey"
    FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
