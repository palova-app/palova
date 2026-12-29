-- Simulateur de golf : premier sport LOUÉ EN ENTIER (celui qui réserve paie tout, les joueurs
-- qu'il ajoute ne doivent rien).
--
-- ⚠️ Additive et idempotente. La migration `add_sports_catalog` a déjà tourné partout : la
-- compléter ne poserait rien, d'où cette migration à part.
ALTER TABLE "sports" ADD COLUMN IF NOT EXISTS "sold_whole" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "sports" ("id", "key", "name", "resource_noun", "default_slot_step_min", "default_durations_min", "surfaces", "published", "has_lighting", "icon", "sold_whole", "created_at", "updated_at")
VALUES (gen_random_uuid()::text, 'golf-sim', 'Simulateur de golf', 'simulateur', 30, ARRAY[60, 120], ARRAY[]::text[], true, false, '⛳', true, now(), now())
ON CONFLICT ("key") DO NOTHING;
