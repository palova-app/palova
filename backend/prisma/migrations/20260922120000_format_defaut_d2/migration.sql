-- Le format de score propose a la creation d'un tournoi devient D2
-- (1 set de 9 jeux avec point decisif), a la place de B1.
--
-- Defaut de COLONNE seulement : aucun UPDATE, les tournois deja crees gardent
-- leur format. En pratique ce defaut ne sert qu'aux tournois inseres sans format
-- explicite (le decor de demo) ; le formulaire d'admin en envoie toujours un.
ALTER TABLE "tournaments" ALTER COLUMN "score_format" SET DEFAULT 'D2';
