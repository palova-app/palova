ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "prorate_season" BOOLEAN NOT NULL DEFAULT true;
