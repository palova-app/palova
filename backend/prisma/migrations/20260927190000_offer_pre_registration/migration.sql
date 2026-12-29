-- Pré-inscription aux offres. Additive : aucune ligne existante ne change de comportement.
DO $$ BEGIN
  CREATE TYPE "PreRegistrationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REFUSED', 'CANCELLED', 'PAID');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "pre_registration" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "package_templates"  ADD COLUMN IF NOT EXISTS "pre_registration" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "clubs"              ADD COLUMN IF NOT EXISTS "pre_registration_email" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "offer_pre_registrations" (
  "id" TEXT NOT NULL,
  "club_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "plan_id" TEXT,
  "package_template_id" TEXT,
  "comment" TEXT,
  "status" "PreRegistrationStatus" NOT NULL DEFAULT 'PENDING',
  "decision_note" TEXT,
  "decided_by_user_id" TEXT,
  "decided_at" TIMESTAMP(3),
  "paid_at" TIMESTAMP(3),
  "subscription_id" TEXT,
  "member_package_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "offer_pre_registrations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "offer_pre_registrations_club_id_status_idx" ON "offer_pre_registrations"("club_id", "status");
CREATE INDEX IF NOT EXISTS "offer_pre_registrations_user_id_status_idx" ON "offer_pre_registrations"("user_id", "status");

DO $$ BEGIN
  ALTER TABLE "offer_pre_registrations" ADD CONSTRAINT "offer_pre_registrations_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_pre_registrations" ADD CONSTRAINT "offer_pre_registrations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_pre_registrations" ADD CONSTRAINT "offer_pre_registrations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_pre_registrations" ADD CONSTRAINT "offer_pre_registrations_package_template_id_fkey" FOREIGN KEY ("package_template_id") REFERENCES "package_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
