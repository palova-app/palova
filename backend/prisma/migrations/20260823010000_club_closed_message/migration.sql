-- Page servie quand le site du club est fermé : motif + deux textes retouchables.
-- ⚠️ Défaut COMING_SOON = ce que la page annonçait en dur jusqu'ici : aucune ligne existante
-- ne change d'affichage. Textes NULL = les textes du motif (registre frontend).
ALTER TABLE "clubs" ADD COLUMN "closed_reason" TEXT NOT NULL DEFAULT 'COMING_SOON';
ALTER TABLE "clubs" ADD COLUMN "closed_badge" TEXT;
ALTER TABLE "clubs" ADD COLUMN "closed_message" TEXT;
