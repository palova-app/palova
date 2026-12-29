-- 3e origine de banc : joueur dont le binome en liste d'attente a ete libere pour
-- servir de remplacant ailleurs (cf. replacePlayer + releaseWaitlistedRegId).
-- Swap de type plutot qu'ALTER TYPE ... ADD VALUE : ce dernier est interdit dans une
-- transaction des lors que la valeur ajoutee est reutilisee aussitot, et ce depot
-- applique ses migrations a la main via `prisma db execute`. Meme forme que
-- 20260729190000_formats_match_fft.
-- Aucun DEFAULT sur tournament_bench_entries.source : rien a deposer/reposer.
CREATE TYPE "BenchSource_new" AS ENUM ('FORFEIT','WALK_IN','WAITLIST_RELEASED');

ALTER TABLE "tournament_bench_entries"
  ALTER COLUMN "source" TYPE "BenchSource_new" USING ("source"::text::"BenchSource_new");

DROP TYPE "BenchSource";
ALTER TYPE "BenchSource_new" RENAME TO "BenchSource";
