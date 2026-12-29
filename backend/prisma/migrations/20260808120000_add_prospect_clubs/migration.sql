-- CreateEnum
CREATE TYPE "ProspectStatus" AS ENUM ('TO_SEND', 'SENT', 'REPLIED', 'UNSUBSCRIBED', 'BOUNCED', 'EXCLUDED');

-- CreateTable
CREATE TABLE "prospect_clubs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "city" TEXT,
    "region" TEXT,
    "source" TEXT,
    "code" TEXT NOT NULL,
    "status" "ProspectStatus" NOT NULL DEFAULT 'TO_SEND',
    "sent_at" TIMESTAMP(3),
    "visit_count" INTEGER NOT NULL DEFAULT 0,
    "first_visit_at" TIMESTAMP(3),
    "last_visit_at" TIMESTAMP(3),
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospect_clubs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prospect_campaign" (
    "id" TEXT NOT NULL,
    "running" BOOLEAN NOT NULL DEFAULT false,
    "daily_quota" INTEGER NOT NULL DEFAULT 20,
    "bounce_total" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "suspended_at" TIMESTAMP(3),
    "suspended_reason" TEXT,

    CONSTRAINT "prospect_campaign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prospect_clubs_email_key" ON "prospect_clubs"("email");
CREATE UNIQUE INDEX "prospect_clubs_code_key" ON "prospect_clubs"("code");
CREATE INDEX "prospect_clubs_status_idx" ON "prospect_clubs"("status");
