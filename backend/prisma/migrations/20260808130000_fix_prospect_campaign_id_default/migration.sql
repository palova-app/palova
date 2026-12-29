-- Corrige une dérive schéma ↔ migrations détectée par la CI (job "Migrations sur base
-- vierge") : schema.prisma déclare `id String @id @default("campaign")` sur
-- ProspectCampaign, mais la migration 20260808120000_add_prospect_clubs qui a créé la
-- table ne posait pas ce défaut au niveau SQL.
ALTER TABLE "prospect_campaign" ALTER COLUMN "id" SET DEFAULT 'campaign';
