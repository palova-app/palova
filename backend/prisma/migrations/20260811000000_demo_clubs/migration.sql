CREATE TABLE "demo_clubs" (
    "club_id" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "options" JSONB NOT NULL,
    "player_user_id" TEXT NOT NULL,
    "player_email" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demo_clubs_pkey" PRIMARY KEY ("club_id")
);

ALTER TABLE "demo_clubs" ADD CONSTRAINT "demo_clubs_club_id_fkey"
    FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
