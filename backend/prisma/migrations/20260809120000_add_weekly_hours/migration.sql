-- Additif seulement : les colonnes d'heures entières (open_hour / close_hour) restent
-- en place et cessent simplement d'être lues. Leur suppression est une passe ultérieure.
ALTER TABLE "clubs"     ADD COLUMN "weekly_hours" JSONB;
ALTER TABLE "resources" ADD COLUMN "weekly_hours" JSONB;
