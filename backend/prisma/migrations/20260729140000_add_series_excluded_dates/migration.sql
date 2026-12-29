-- AlterTable
ALTER TABLE "club_event_series" ADD COLUMN "excluded_dates" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "reservation_series" ADD COLUMN "excluded_dates" JSONB NOT NULL DEFAULT '[]';
