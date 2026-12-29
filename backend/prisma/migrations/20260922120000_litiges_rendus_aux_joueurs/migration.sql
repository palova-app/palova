-- Le club n'arbitre plus les désaccords de score (2026-09-22) : les joueurs s'arrangent entre
-- eux, et un désaccord non résolu à l'échéance annule le match.
-- Les litiges déjà ouverts reçoivent une échéance de 24 h à partir d'aujourd'hui. Ils gardent
-- (ou reçoivent) `disputed_at` : sans accord d'ici là, ils seront annulés.
-- Ne touche que les matchs encore ouverts.

UPDATE "match_players" mp
SET "confirmation" = 'PENDING'
FROM "matches" m
WHERE mp."match_id" = m."id"
  AND m."status" = 'DISPUTED'
  AND mp."confirmation" = 'DISPUTED';

UPDATE "matches"
SET "status" = 'PENDING',
    "disputed_at" = COALESCE("disputed_at", NOW()),
    "confirm_deadline" = NOW() + INTERVAL '24 hours',
    "updated_at" = NOW()
WHERE "status" = 'DISPUTED'
   OR ("status" = 'PENDING' AND "disputed_at" IS NOT NULL AND "confirm_deadline" < NOW());
