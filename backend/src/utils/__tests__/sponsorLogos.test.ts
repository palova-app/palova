import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LOGO_SAFE_RIGHT, LOGO_W, SPONSORS, ecrireLogoSponsor, hasDrawnMark, sponsorLogoSvg,
} from '../sponsorLogos';

/** Chaque `<text>` à largeur imposée, sous la forme (x, textLength). */
function blocsDeTexte(svg: string): Array<{ x: number; width: number }> {
  return [...svg.matchAll(/<text[^>]*\sx="([\d.]+)"[^>]*\stextLength="([\d.]+)"/g)]
    .map((m) => ({ x: Number(m[1]), width: Number(m[2]) }));
}

describe('marques des partenaires', () => {
  it('donne une marque DESSINÉE à chaque partenaire du décor', () => {
    // ⚠️ Garde du renommage : renommer un partenaire sans toucher `MARQUES` le fait retomber
    // sur le monogramme de repli — un décor qui redevient une vignette d'initiales, en silence.
    for (const s of SPONSORS) expect([s.name, hasDrawnMark(s.name)]).toEqual([s.name, true]);
  });

  it('reste un SVG valide quand le nom porte une esperluette', () => {
    // « Raquettes & Co » : un `&` nu invalide le XML et le logo ne se charge pas DU TOUT.
    // Le défaut a déjà été vécu sur cette surface exacte.
    for (const s of SPONSORS) {
      expect(sponsorLogoSvg(s.name, s.color)).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#)/);
    }
  });

  it('tient dans la toile — aucune signature ne déborde de la plaque', () => {
    // La largeur des textes est IMPOSÉE (`textLength`), donc calculable sans police : c'est ce
    // qui rend ce contrôle possible, et c'est ce qui casserait à la première marque ajoutée
    // au jugé. Un débordement se verrait en tuile d'auth par un mot tronqué à droite.
    for (const s of SPONSORS) {
      for (const b of blocsDeTexte(sponsorLogoSvg(s.name, s.color))) {
        expect([s.name, b.x + b.width <= LOGO_SAFE_RIGHT]).toEqual([s.name, true]);
      }
    }
  });

  it('porte la teinte du partenaire, jamais une couleur en dur', () => {
    for (const s of SPONSORS) expect(sponsorLogoSvg(s.name, s.color)).toContain(s.color);
  });

  it('pose une plaque OPAQUE — la table admin affiche le logo sur fond SOMBRE en thème nuit', () => {
    const svg = sponsorLogoSvg(SPONSORS[0].name, SPONSORS[0].color);
    expect(svg).toContain(`<rect width="${LOGO_W}" height="80" rx="12" fill="#ffffff"/>`);
  });

  describe('repli monogramme (partenaire hors catalogue)', () => {
    it('porte les initiales des mots porteurs', () => {
      // « du » est un mot outil : « Cave du Château » donne CC, jamais CD.
      expect(sponsorLogoSvg('Cave du Château', '#7a4bd0')).toContain('>CC<');
    });

    it('ne déborde pas, même sur un nom à rallonge', () => {
      const svg = sponsorLogoSvg('Association Sportive des Coteaux de la Vallée', '#7a4bd0');
      for (const b of blocsDeTexte(svg)) expect(b.x + b.width).toBeLessThanOrEqual(LOGO_SAFE_RIGHT);
    });

    it('n’étire PAS un nom court sur toute la largeur', () => {
      // `lengthAdjust="spacingAndGlyphs"` étire les glyphes : imposer 146 px à quatre lettres
      // les déformerait en accordéon.
      const [bloc] = blocsDeTexte(sponsorLogoSvg('Kiné', '#7a4bd0'));
      expect(bloc.width).toBeLessThan(80);
    });
  });
});

describe('ecrireLogoSponsor', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-sponsor-'));
  const prevUploads = process.env.UPLOADS_DIR;
  beforeAll(() => { process.env.UPLOADS_DIR = dir; });
  afterAll(() => {
    if (prevUploads === undefined) delete process.env.UPLOADS_DIR; else process.env.UPLOADS_DIR = prevUploads;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('écrit un VRAI fichier là où le téléversement d’un logo le déposerait', () => {
    // ⚠️ Pas de data-URI : `assetUrl()` ne laisse passer que http(s) et préfixe tout le reste
    // par l'URL de l'API — un `data:` en ressortirait cassé.
    const url = ecrireLogoSponsor('Raquettes & Co', '#096aca');
    expect(url).toMatch(/^\/uploads\/sponsors\/demo-raquettes-co-[0-9a-f]{8}\.svg$/);
    expect(fs.existsSync(path.join(dir, url.replace('/uploads/', '')))).toBe(true);
  });

  it('dérive le nom de fichier du NOM — les deux seeds écrivent donc les mêmes fichiers', () => {
    // Sans cette dérivation interne, une normalisation différente de chaque côté laisserait
    // des fichiers orphelins au lieu de réécrire le décor.
    expect(ecrireLogoSponsor('Kiné du Sport', '#007a3d')).toContain('/demo-kine-du-sport-');
  });

  it('rejouer le décor à l’identique ne change PAS l’URL', () => {
    // Le décor est rejoué chaque nuit : une URL neuve à chaque passage ferait retélécharger
    // tous les logos et laisserait un fichier mort par nuit.
    const a = ecrireLogoSponsor('Kiné du Sport', '#007a3d');
    expect(ecrireLogoSponsor('Kiné du Sport', '#007a3d')).toBe(a);
  });

  it('RETOUCHER une marque change l’URL — sinon la retouche est invisible pendant un an', () => {
    // ⚠️ Le cœur du versionnement : `/uploads` est servi en `max-age=365d, immutable`, donc à
    // nom de fichier constant un navigateur qui a déjà vu le logo ne le redemande jamais.
    const avant = ecrireLogoSponsor('Cave du Château', '#7a4bd0');
    const apres = ecrireLogoSponsor('Cave du Château', '#1f7a4b');
    expect(apres).not.toBe(avant);
  });

  it('emporte la version précédente du MÊME partenaire, et elle seule', () => {
    const voisin = ecrireLogoSponsor('Cave', '#7a4bd0');       // slug préfixe de « cave-du-chateau »
    const avant = ecrireLogoSponsor('Cave du Château', '#7a4bd0');
    const apres = ecrireLogoSponsor('Cave du Château', '#be3e1e');
    expect(fs.existsSync(path.join(dir, avant.replace('/uploads/', '')))).toBe(false);
    expect(fs.existsSync(path.join(dir, apres.replace('/uploads/', '')))).toBe(true);
    // ⚠️ Le motif est ancré, DANS LES DEUX SENS : « Cave du Château » ne doit pas emporter les
    // fichiers de « Cave », ni « Cave » ceux de « Cave du Château ».
    expect(fs.existsSync(path.join(dir, voisin.replace('/uploads/', '')))).toBe(true);
    ecrireLogoSponsor('Cave', '#be3e1e');
    expect(fs.existsSync(path.join(dir, apres.replace('/uploads/', '')))).toBe(true);
  });
});
