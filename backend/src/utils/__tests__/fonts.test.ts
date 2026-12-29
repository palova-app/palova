import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { CARD_FONT, bundledFontsDir, writeFontconfigDir } from '../fonts';

describe('polices embarquées', () => {
  it('les trois graisses et la licence sont versionnées', () => {
    for (const f of ['Geist-Regular.ttf', 'Geist-SemiBold.ttf', 'Geist-Bold.ttf', 'OFL.txt']) {
      expect(fs.existsSync(path.join(bundledFontsDir(), f))).toBe(true);
    }
  });

  it('la configuration déclare NOS polices ET celles du système', () => {
    const conf = fs.readFileSync(path.join(writeFontconfigDir(), 'fonts.conf'), 'utf8');
    expect(conf).toContain(bundledFontsDir().replace(/\\/g, '/'));
    expect(conf).toContain('/usr/share/fonts');
    // ⚠️ Jamais d'`<include>` : cf. le commentaire de `writeFontconfigDir`, cette ligne fait
    // échouer TOUTE la configuration en silence.
    expect(conf).not.toContain('<include');
  });

  /**
   * ⚠️ Le rendu est mesuré dans un PROCESS ENFANT, et ce n'est pas un détour : `FONTCONFIG_PATH`
   * doit exister AVANT le démarrage du process (fontconfig s'initialise au chargement de sharp).
   * Compter sur l'environnement du test rendait ce test dépendant du MODE d'exécution de Jest —
   * vert avec des workers (des process enfants, qui héritent), rouge lancé seul (Jest tourne
   * alors « in band », dans le process principal, où la variable arrive trop tard). L'enfant
   * teste donc exactement le mécanisme réel, dans tous les modes.
   *
   * ⚠️ Test non vacant : si Geist n'était pas résolue, fontconfig servirait le MÊME repli aux
   * deux rendus et les octets seraient identiques. C'est le seul garde-fou contre le pire cas —
   * un repli silencieux qui envoie en production une carte « presque bien ».
   */
  it('rendre en Geist ne donne pas la même image qu’une famille inexistante', () => {
    const script = `
      const sharp = require('sharp');
      const svg = (f) => '<svg width="400" height="80" xmlns="http://www.w3.org/2000/svg">'
        + '<rect width="400" height="80" fill="#fff"/>'
        + '<text x="10" y="55" font-family="' + f + '" font-size="40" font-weight="700" fill="#000">2 PLACES 20h00</text></svg>';
      Promise.all([
        sharp(Buffer.from(svg(process.argv[1]))).png().toBuffer(),
        sharp(Buffer.from(svg('PalovaAucuneTellePolice'))).png().toBuffer(),
      ]).then(([a, b]) => console.log(a.equals(b) ? 'identiques' : 'differentes'));
    `;
    const out = execFileSync(process.execPath, ['-e', script, CARD_FONT], {
      env: { ...process.env, FONTCONFIG_PATH: writeFontconfigDir() },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(out.trim()).toBe('differentes');
  });
});
