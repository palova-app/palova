-- Date de l'événement annoncé, distincte de valid_until (fin d'affichage du kiosque).
ALTER TABLE "announcements" ADD COLUMN "event_at" TIMESTAMP(3);
