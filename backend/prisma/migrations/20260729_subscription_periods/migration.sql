CREATE TYPE "BillingMode" AS ENUM ('ONE_OFF', 'RECURRING');
ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'PAST_DUE';

-- Renommages : le prix n'est plus mensuel, c'est le prix d'une période.
ALTER TABLE "subscription_plans" RENAME COLUMN "monthly_price" TO "period_price";
ALTER TABLE "subscriptions"      RENAME COLUMN "monthly_price_snapshot" TO "period_price_snapshot";

-- period_months reprend ce que commitment_months portait RÉELLEMENT (la durée de validité),
-- puis commitment_months redevient l'engagement, à zéro faute d'en avoir jamais eu.
ALTER TABLE "subscription_plans" ADD COLUMN "period_months" INTEGER;
UPDATE "subscription_plans" SET "period_months" = "commitment_months";
ALTER TABLE "subscription_plans" ALTER COLUMN "period_months" SET NOT NULL;
UPDATE "subscription_plans" SET "commitment_months" = 0;
ALTER TABLE "subscription_plans" ALTER COLUMN "commitment_months" SET DEFAULT 0;

ALTER TABLE "subscription_plans"
  ADD COLUMN "billing_mode" "BillingMode" NOT NULL DEFAULT 'ONE_OFF',
  ADD COLUMN "fixed_start_at" TIMESTAMP(3),
  ADD COLUMN "fixed_end_at"   TIMESTAMP(3),
  ADD COLUMN "sale_opens_at"  TIMESTAMP(3),
  ADD COLUMN "sale_closes_at" TIMESTAMP(3);

ALTER TABLE "subscriptions"
  ADD COLUMN "billing_mode" "BillingMode" NOT NULL DEFAULT 'ONE_OFF',
  ADD COLUMN "period_months" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "commitment_ends_at" TIMESTAMP(3),
  ADD COLUMN "cancel_at" TIMESTAMP(3),
  ADD COLUMN "cancel_set_by_user_id" TEXT,
  ADD COLUMN "cancel_is_early" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stripe_subscription_id" TEXT,
  ADD COLUMN "renewal_deadline_at" TIMESTAMP(3),
  ADD COLUMN "renewal_notice_sent_for" TIMESTAMP(3),
  ADD COLUMN "renewal_notice_sent_at" TIMESTAMP(3),
  ADD COLUMN "free_exit_since" TIMESTAMP(3);

-- Reprise : les abonnements existants héritent de la durée réelle de leur plan.
UPDATE "subscriptions" s
   SET "period_months" = p."period_months"
  FROM "subscription_plans" p
 WHERE p."id" = s."plan_id";

CREATE UNIQUE INDEX "subscriptions_stripe_subscription_id_key"
  ON "subscriptions"("stripe_subscription_id");
-- Le job Chatel filtre sur cette colonne toutes les 15 min : sans index il scanne la table.
CREATE INDEX "subscriptions_renewal_deadline_at_idx"
  ON "subscriptions"("renewal_deadline_at");
