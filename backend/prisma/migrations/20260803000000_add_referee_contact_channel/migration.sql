CREATE TYPE "RefereeContactChannel" AS ENUM ('MESSAGING', 'PHONE', 'EMAIL');

ALTER TABLE "club_subscribers"
  ADD COLUMN "referee_contact_channel" "RefereeContactChannel" NOT NULL DEFAULT 'MESSAGING',
  ADD COLUMN "referee_contact_value" TEXT;
