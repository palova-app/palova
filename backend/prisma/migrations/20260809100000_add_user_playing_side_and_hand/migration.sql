-- Côté de jeu et main déclarés par le joueur (facultatifs, jamais déduits) — spec
-- 2026-08-09 fiche-joueur-et-equilibre : sert la phrase d'équilibre des parties ouvertes
-- et l'en-tête de la fiche joueur.
DO $$ BEGIN
  CREATE TYPE "PlayingSide" AS ENUM ('LEFT', 'RIGHT', 'BOTH');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "Handedness" AS ENUM ('RIGHT', 'LEFT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "playing_side" "PlayingSide";
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dominant_hand" "Handedness";
