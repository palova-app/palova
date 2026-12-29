-- L'ambiance « brume » (le papier bleuté du tournoi) devient l'ambiance par défaut du site
-- (décision d'Emil du 2026-09-23 : « j'aime bien cette couleur, on peut la garder partout »).
--
-- 1. Défaut de colonne : les clubs créés à partir de maintenant naissent en « brume ».
--    ⚠️ Doit rester égal à DEFAULT_BACKGROUND_TINT (frontend/lib/theme.ts) — une garde le vérifie.
-- 2. Les clubs encore en « sable » passent en « brume » : « sable » était le défaut de colonne,
--    donc la valeur de TOUT club qui n'a jamais touché à son ambiance. Ceux qui en ont choisi une
--    autre (neige, terre, ardoise) ne bougent pas.
--    ⚠️ Un club qui aurait choisi « sable » EXPRÈS bascule aussi — rien ne le distingue en base.
--    Il le retrouve en un clic dans Réglages → Identité.
-- Idempotente : rejouée, elle ne change plus rien.
ALTER TABLE "clubs" ALTER COLUMN "background_tint" SET DEFAULT 'brume';
UPDATE "clubs" SET "background_tint" = 'brume' WHERE "background_tint" = 'sable';
