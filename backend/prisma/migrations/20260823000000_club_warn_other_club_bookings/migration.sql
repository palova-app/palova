-- Mur fermé : prévenir ou non le joueur qu'il a des réservations dans d'autres clubs.
ALTER TABLE "clubs" ADD COLUMN "warn_other_club_bookings" BOOLEAN NOT NULL DEFAULT true;
