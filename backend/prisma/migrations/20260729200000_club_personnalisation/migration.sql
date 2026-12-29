-- Personnalisation visuelle du club (spec 2026-07-29). Additif : aucune colonne existante
-- n'est touchée, les valeurs par défaut reproduisent le rendu actuel.
--
-- Ce SQL n'existait que dans `prisma/migrations/manual/`, un dossier sans `migration.sql` :
-- `prisma migrate deploy` le comptait comme une migration et refusait de demarrer (P3015),
-- ce qui bloquait TOUT deploiement de production depuis le 29/07. Le dossier a ete deplace
-- vers `prisma/manual-sql/` (hors du repertoire des migrations) et son contenu promu ici.
--
-- `IF NOT EXISTS` : la base de dev porte deja ces colonnes (appliquees a la main), la
-- migration doit donc rester rejouable sans erreur.
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS background_tint TEXT NOT NULL DEFAULT 'sable';
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS title_font      TEXT NOT NULL DEFAULT 'sport';
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS tagline         TEXT;
