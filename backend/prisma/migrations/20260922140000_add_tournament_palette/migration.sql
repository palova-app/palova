-- La couleur de la section tournoi, choisie par le juge-arbitre pour SON épreuve.
--
-- ⚠️ Nullable et SANS défaut de colonne : le défaut vit dans le registre
-- (`services/tournamentDraw/tournamentPalette.ts`), une seule fois. Un `DEFAULT 'BLEU'` ici
-- serait une seconde source de vérité, qui dériverait le jour où l'on change de palette par
-- défaut. `NULL` et « clé inconnue » se résolvent au même endroit, à la lecture.
--
-- ⚠️ Aucun UPDATE : tous les tournois existants restent à NULL et s'affichent donc exactement
-- comme avant. Additive et idempotente.
ALTER TABLE "tournaments" ADD COLUMN IF NOT EXISTS "palette" TEXT;
