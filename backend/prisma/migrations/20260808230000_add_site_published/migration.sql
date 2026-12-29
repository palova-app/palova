-- Publication du site par le club. DEFAULT true : les clubs existants sont deja publics,
-- la migration ne doit eteindre personne. La creation ecrit false explicitement.
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "site_published" BOOLEAN NOT NULL DEFAULT true;
