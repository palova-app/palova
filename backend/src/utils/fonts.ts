import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Police des images générées (cartes OG de parties, de tournois et d'events) : la MÊME que
 * celle du site (`frontend/app/layout.tsx` → Geist Sans).
 *
 * ⚠️ Jusqu'au 2026-08-18 les cartes demandaient « DejaVu Sans » : sur le serveur Linux c'est
 * DejaVu qui gagnait, et l'image ne pouvait pas ressembler au produit.
 */
export const CARD_FONT = 'Geist';

/** Dossier des polices versionnées avec le code (jamais `uploads/`, absent d'une machine neuve). */
export function bundledFontsDir(): string {
  return path.join(process.cwd(), 'assets', 'fonts');
}

/**
 * Écrit une configuration fontconfig qui déclare NOS polices en plus de celles du système, et
 * rend son dossier (à mettre dans `FONTCONFIG_PATH`).
 *
 * ⚠️ **En production, ce n'est PAS ce qui fait que les cartes sortent en Geist** : c'est le
 * `Dockerfile`, qui copie les `.ttf` dans `/usr/share/fonts` et lance `fc-cache`. Poser
 * `FONTCONFIG_PATH` depuis JavaScript ne sert à rien — mesuré des deux côtés le 2026-08-18 :
 * fontconfig est initialisée au chargement de sharp, donc une variable posée par le code arrive
 * toujours trop tard (et sur Windows, le CRT fige de toute façon sa copie de l'environnement au
 * démarrage du process). La variable doit exister AVANT le process : c'est ce que fait
 * `jest.globalSetup.ts` pour les tests, et ce qu'il faut faire à la main pour regarder une carte
 * en Geist en développement :
 *
 *     FONTCONFIG_PATH=<le dossier rendu ici> node -r ts-node/register mon-script.ts
 *
 * ⚠️ La configuration DÉCLARE AUSSI les dossiers de polices du système : sans eux, on
 * remplacerait tout le jeu de polices de la machine par nos trois fichiers, et le moindre
 * caractère absent de Geist (emoji, alphabet non latin) ne se rasteriserait plus du tout. Un
 * `<dir>` qui n'existe pas est simplement ignoré, d'où la liste des trois plateformes.
 * ⚠️ Surtout PAS `<include>/etc/fonts/fonts.conf</include>`, même avec `ignore_missing="yes"` :
 * mesuré sur Windows, la présence de cette ligne fait échouer TOUTE la configuration en silence
 * — Geist n'est alors pas résolue et le rendu part dans la police de repli, exactement le défaut
 * qu'on veut empêcher.
 */
export function writeFontconfigDir(): string {
  const dir = bundledFontsDir();
  const confDir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-fontconfig-'));
  const cacheDir = path.join(confDir, 'cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(confDir, 'fonts.conf'), `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${dir.replace(/\\/g, '/')}</dir>
  <dir>/usr/share/fonts</dir>
  <dir>/usr/local/share/fonts</dir>
  <dir>WINDOWSFONTDIR</dir>
  <cachedir>${cacheDir.replace(/\\/g, '/')}</cachedir>
</fontconfig>
`);
  return confDir;
}
