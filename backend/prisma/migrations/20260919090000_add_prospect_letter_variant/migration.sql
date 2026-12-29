-- Quelle lettre ce club a reçue : 'LONG' (HTML mis en page) ou 'SHORT' (texte nu).
-- Additive et idempotente. Les lignes déjà écrites restent à NULL : elles ont toutes reçu
-- la version longue, seule existante avant cette date — on ne les réécrit pas, une valeur
-- posée après coup se lirait comme un tirage qui n'a jamais eu lieu.
ALTER TABLE "prospect_clubs" ADD COLUMN IF NOT EXISTS "letter_variant" TEXT;

-- Le tirage des clubs qui restent à écrire se fait ici, une fois pour toutes : ainsi l'aperçu
-- d'une ligne montre dès maintenant la lettre qu'elle recevra vraiment, au lieu d'en annoncer
-- une que le tirage de l'envoi pourrait démentir.
-- ⚠️ `WHERE letter_variant IS NULL` : rejouer cette migration ne rebat jamais un tirage déjà fait.
UPDATE "prospect_clubs"
SET "letter_variant" = CASE WHEN random() < 0.5 THEN 'SHORT' ELSE 'LONG' END
WHERE "status" = 'TO_SEND' AND "letter_variant" IS NULL;
