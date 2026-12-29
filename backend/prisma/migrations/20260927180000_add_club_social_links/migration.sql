-- Réseaux du club (« Nous suivre », page Le club). Additive : défaut liste vide.
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "social_links" JSONB NOT NULL DEFAULT '[]';
