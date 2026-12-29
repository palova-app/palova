-- Un match contesté ne doit plus JAMAIS se valider tout seul, et son fil de discussion doit
-- rester ouvert en écriture même après une correction qui le repasse en PENDING.
-- Purement additive : colonne nullable, aucune donnée existante touchée.
ALTER TABLE "matches" ADD COLUMN "disputed_at" TIMESTAMP(3);

-- L'auto-validation filtre sur `disputed_at IS NULL` : index partiel sur les seuls matchs
-- jamais contestés, qui sont les seuls qu'elle ramasse.
CREATE INDEX "matches_status_confirm_deadline_undisputed_idx"
  ON "matches" ("status", "confirm_deadline")
  WHERE "disputed_at" IS NULL;

-- Les matchs DÉJÀ en litige au moment du déploiement n'ont pas de date de contestation
-- connue ; on prend celle de leur dernière modification, faute de mieux. Sans ça ils
-- resteraient auto-validables, ce qui est exactement ce que la colonne empêche.
UPDATE "matches" SET "disputed_at" = "updated_at" WHERE "status" = 'DISPUTED';
