-- Club épinglé par le joueur (préférence d'affichage privée, ordonne les listes de clubs).
ALTER TABLE "club_subscribers" ADD COLUMN IF NOT EXISTS "is_favorite" BOOLEAN NOT NULL DEFAULT false;
