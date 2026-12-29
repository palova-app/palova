-- Frais de réservation en ligne Palova (0,10 EUR / place), en centimes. Additif : NULL pour tout
-- paiement existant ou sans frais. `platform_fee_refunded` : le frais a été rendu au joueur
-- (annulation par le club, etc.) — exclu du relevé club.
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "platform_fee_cents" INTEGER;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "platform_fee_refunded" BOOLEAN NOT NULL DEFAULT false;
