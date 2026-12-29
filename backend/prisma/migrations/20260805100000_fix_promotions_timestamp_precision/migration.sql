-- Résorbe la dérive schéma ↔ migrations sur `promotions`, détectée par le job de CI
-- « Aucune dérive schéma ↔ migrations » (2026-08-05).
--
-- La migration d'origine (20260715000000_add_promotions) écrivait :
--   "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
--   "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
-- Or `TIMESTAMP` nu vaut TIMESTAMP(6) en Postgres, alors que Prisma attend TIMESTAMP(3) pour
-- un `DateTime` sans annotation `@db.*`. Et `updatedAt DateTime @updatedAt` est géré par le
-- CLIENT Prisma : le modèle ne déclare aucun défaut en base pour cette colonne.
--
-- Même classe de correctif que 20260717130000_fix_match_alert_timestamp_precision, et même
-- sens : on aligne la BASE sur le schéma, pas l'inverse.
--
-- La réduction 6 → 3 tronque les microsecondes en millisecondes sur des horodatages
-- techniques de promotions ; aucune logique métier ne les lit à cette précision.

ALTER TABLE "promotions"
  ALTER COLUMN "created_at" TYPE TIMESTAMP(3),
  ALTER COLUMN "updated_at" TYPE TIMESTAMP(3),
  ALTER COLUMN "updated_at" DROP DEFAULT;
