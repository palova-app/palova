-- Pointeur vers la revision legale reellement acceptee (Lot C), a cote de chaque
-- cgv_accepted_at existant (Reservation deja migre en 2026-06 ; les 3 autres en 2026-07-18).
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "cgv_revision_id" TEXT;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "cgv_revision_id" TEXT;
ALTER TABLE "tournament_registrations" ADD COLUMN IF NOT EXISTS "cgv_revision_id" TEXT;
ALTER TABLE "event_registrations" ADD COLUMN IF NOT EXISTS "cgv_revision_id" TEXT;
