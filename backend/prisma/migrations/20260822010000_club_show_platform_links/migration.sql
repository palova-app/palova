-- Le club décide si son site renvoie vers palova.fr (défaut : oui, comportement historique).
ALTER TABLE "clubs" ADD COLUMN "show_platform_links" BOOLEAN NOT NULL DEFAULT true;
