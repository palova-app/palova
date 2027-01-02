-- « Mon padel » : le rang déclaré par le joueur, un par mois. Additive et rejouable.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_declared_rank" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "rank_goal" INTEGER;

CREATE TABLE IF NOT EXISTS "player_declared_ranks" (
  "user_id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "rank" INTEGER NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "player_declared_ranks_pkey" PRIMARY KEY ("user_id", "month"),
  CONSTRAINT "player_declared_ranks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
