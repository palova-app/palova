-- Catalogue des sports gérés par la plateforme.
--
-- Jusqu'ici, AUCUN chemin ne posait ce catalogue en production : `prisma/seed.ts` ne part jamais
-- en prod, et `prospectDemo/populate.ts` n'upsertait que le padel. Conséquence invisible mais
-- totale : impossible de créer un club de tennis (`addClubSport` n'a aucun `Sport` à rattacher).
--
-- Additif et idempotent : `ON CONFLICT (key) DO NOTHING` laisse intacte toute ligne déjà posée
-- (le padel de production, dont l'`id` est référencé par des `club_sports` existants).
-- Les colonnes non citées prennent leur défaut de schéma (`id`, `created_at`, `updated_at`).
INSERT INTO "sports" ("id", "key", "name", "resource_noun", "default_slot_step_min", "default_durations_min", "surfaces", "published", "has_lighting", "icon", "created_at", "updated_at")
VALUES
  (gen_random_uuid()::text, 'padel',      'Padel',      'terrain', 30, ARRAY[90],          ARRAY[]::text[], true, true, '🎾', now(), now()),
  (gen_random_uuid()::text, 'tennis',     'Tennis',     'court',   30, ARRAY[60, 90, 120], ARRAY[
     'Béton poreux', 'Dalles plastiques', 'Enrobé poreux', 'Gazon naturel', 'Gazon synthétique',
     'Moquette', 'Parquet', 'Résine', 'Sable',
     'Tapis caoutchouc / Revêtement caoutchouc', 'Tapis synthétique / Revêtement synthétique',
     'Terre artificielle', 'Terre battue traditionnelle'
   ]::text[], true, true, '🎾', now(), now()),
  (gen_random_uuid()::text, 'pickleball', 'Pickleball', 'court',   30, ARRAY[60, 90],      ARRAY[]::text[], true, true, '🥒', now(), now()),
  (gen_random_uuid()::text, 'squash',     'Squash',     'court',   30, ARRAY[45, 60],      ARRAY[]::text[], true, true, '🟦', now(), now()),
  (gen_random_uuid()::text, 'badminton',  'Badminton',  'terrain', 30, ARRAY[45, 60, 90],  ARRAY[]::text[], true, true, '🏸', now(), now())
ON CONFLICT ("key") DO NOTHING;
