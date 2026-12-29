-- Formats de match FFT (A1 → F) en remplacement des 4 formats maison.
-- Swap de type plutot qu'ALTER TYPE ... ADD VALUE : ce dernier est interdit dans une
-- transaction des lors que la valeur ajoutee est reutilisee aussitot. Le swap est
-- atomique et c'est ce que Prisma genere lui-meme pour un retrait de valeur.
CREATE TYPE "ScoreFormat_new" AS ENUM ('A1','A2','B1','B2','C1','C2','D1','D2','E','F');

ALTER TABLE "tournaments" ALTER COLUMN "score_format" DROP DEFAULT;

ALTER TABLE "tournaments" ALTER COLUMN "score_format" TYPE "ScoreFormat_new" USING (
  CASE "score_format"::text
    WHEN 'BEST_OF_3'          THEN 'A1'
    WHEN 'BEST_OF_3_SUPER_TB' THEN 'B1'
    WHEN 'BEST_OF_3_TB'       THEN 'B1'  -- aucun equivalent FFT : plus proche voisin
    WHEN 'SINGLE_SET_9'       THEN 'D1'
  END::"ScoreFormat_new");

DROP TYPE "ScoreFormat";
ALTER TYPE "ScoreFormat_new" RENAME TO "ScoreFormat";

ALTER TABLE "tournaments" ALTER COLUMN "score_format" SET DEFAULT 'B1';
