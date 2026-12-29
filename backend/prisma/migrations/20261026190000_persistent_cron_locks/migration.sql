CREATE TABLE "cron_locks" (
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "cron_locks_pkey" PRIMARY KEY ("name")
);
