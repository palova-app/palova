-- Moyens d'encaissement nommés par le club (« Chèque vacances », « Carte cadeau »…).
-- Additif : colonne à défaut vide, aucun club existant n'est modifié.
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "custom_payment_methods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
