-- Personnalisation visuelle du club (spec 2026-07-29). Additif : aucune colonne existante
-- n'est touchée, les valeurs par défaut reproduisent le rendu actuel.
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS background_tint TEXT NOT NULL DEFAULT 'sable';
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS title_font      TEXT NOT NULL DEFAULT 'sport';
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS tagline         TEXT;
