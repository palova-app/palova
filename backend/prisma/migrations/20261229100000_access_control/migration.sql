-- Code de porte (clubs en autonomie) : réglage du club et accès posé par réservation.
--   club_access_configs : à part de `clubs`, car elle porte des secrets (chiffrés, jamais relus par l'écran)
--   access_grants       : un accès par réservation, avec son code chiffré et l'état des reprises
-- Additive et idempotente, aucun UPDATE.
CREATE TABLE IF NOT EXISTS "club_access_configs" (
  "club_id" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'NONE',
  "neop_login" TEXT,
  "neop_password_sealed" TEXT,
  "static_code_sealed" TEXT,
  "default_area_id" TEXT,
  "court_areas" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "club_access_configs_pkey" PRIMARY KEY ("club_id"),
  CONSTRAINT "club_access_configs_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "access_grants" (
  "id" TEXT NOT NULL,
  "reservation_id" TEXT NOT NULL,
  "club_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_CODE',
  "area_id" TEXT,
  "external_id" TEXT,
  "code_sealed" TEXT,
  "valid_from" TIMESTAMPTZ,
  "valid_to" TIMESTAMPTZ,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ,
  "last_error" TEXT,
  "silent" BOOLEAN NOT NULL DEFAULT false,
  "locked_until" TIMESTAMPTZ,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "access_grants_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "access_grants_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "access_grants_reservation_id_key" ON "access_grants"("reservation_id");
CREATE INDEX IF NOT EXISTS "access_grants_club_id_status_idx" ON "access_grants"("club_id", "status");
