-- Factures mensuelles des frais de réservation en ligne Palova (commission due par le club).
-- Additif. Numérotation continue propre à Palova (`number`, unique). Pas de clé étrangère vers
-- `clubs` : une facture se conserve 10 ans, même si le club est supprimé (instantané client).
CREATE TABLE IF NOT EXISTS "platform_fee_invoices" (
  "id" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "club_id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "total_cents" INTEGER NOT NULL,
  "payment_count" INTEGER NOT NULL,
  "client_snapshot" JSONB NOT NULL,
  "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_fee_invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_fee_invoices_number_key" ON "platform_fee_invoices"("number");
CREATE UNIQUE INDEX IF NOT EXISTS "platform_fee_invoices_club_id_month_key" ON "platform_fee_invoices"("club_id", "month");
