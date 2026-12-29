import {
  inkOn, contrastRatio, relativeLuminance, INK_DARK, INK_LIGHT, ACCENTS,
  makeTheme, BACKGROUND_TINTS, BackgroundTint, TITLE_FONTS, TitleFontKey, DEFAULT_BACKGROUND_TINT,
} from '../../../lib/theme/theme';
import { TV_BAND_STOPS } from '../../../lib/tournament/tournamentTheme';
import fs from 'fs';
import path from 'path';

describe('relativeLuminance', () => {
  it('encadre le noir et le blanc', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
  });
});

describe('contrastRatio', () => {
  it('vaut 21 entre noir et blanc, 1 pour une couleur avec elle-même', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 5);
  });
});

describe('inkOn', () => {
  // Propriété : sur TOUTE teinte, inkOn doit rendre celle des deux encres qui
  // contraste le mieux — c'est exactement ce que le seuil historique 0,45 ne faisait pas.
  it('rend toujours l’encre de meilleur contraste', () => {
    const samples: string[] = [];
    for (let i = 0; i <= 255; i += 5) {
      const h = i.toString(16).padStart(2, '0');
      samples.push(`#${h}${h}${h}`, `#${h}4080`, `#40${h}80`, `#4080${h}`);
    }
    samples.push(...Object.values(ACCENTS));

    for (const hex of samples) {
      const chosen = inkOn(hex);
      const other = chosen === INK_DARK ? INK_LIGHT : INK_DARK;
      expect(contrastRatio(hex, chosen)).toBeGreaterThanOrEqual(contrastRatio(hex, other));
    }
  });

  // Plancher exact : au point d'égalité des deux encres (L = 0,185), le meilleur contraste
  // atteignable vaut 4,127:1 — c'est la limite de deux encres fixes, pas un réglage.
  it('garantit au moins 4,12:1 sur toute teinte (plancher au point de bascule)', () => {
    for (let i = 0; i <= 255; i += 1) {
      const h = i.toString(16).padStart(2, '0');
      const hex = `#${h}${h}${h}`;
      expect(contrastRatio(hex, inkOn(hex))).toBeGreaterThanOrEqual(4.12);
    }
  });

  it('les 7 accents produits passent 4,5:1 (régression : apricot était à 1,97:1)', () => {
    for (const hex of Object.values(ACCENTS)) {
      expect(contrastRatio(hex, inkOn(hex))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('hex invalide : ne jette pas', () => {
    expect(() => inkOn('pas-une-couleur')).not.toThrow();
  });
});

describe('ACCENTS.blue (couleur de marque)', () => {
  it('est assez profond pour porter du texte clair', () => {
    expect(inkOn(ACCENTS.blue)).toBe(INK_LIGHT);
    expect(contrastRatio(ACCENTS.blue, INK_LIGHT)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('ambiances de fond', () => {
  const TINTS: BackgroundTint[] = ['brume', 'sable', 'neige', 'sauge', 'lavande', 'terre', 'ardoise'];

  it('expose exactement les 7 ambiances du catalogue', () => {
    expect(Object.keys(BACKGROUND_TINTS).sort()).toEqual([...TINTS].sort());
  });

  // LA garantie : une ambiance ne peut pas casser la lisibilité, quel que soit le mode.
  it('chaque couple (ambiance, mode) garde 4,5:1 sur les textes', () => {
    for (const tint of TINTS) {
      for (const mode of ['daylight', 'floodlit'] as const) {
        const th = makeTheme(mode, { tint });
        expect(contrastRatio(th.text, th.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(th.text, th.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(th.textMute, th.surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  // Depuis le 2026-09-23 le défaut est « brume » (le papier du tournoi), plus « sable ».
  it('« brume » est l’ambiance par défaut', () => {
    expect(DEFAULT_BACKGROUND_TINT).toBe('brume');
    for (const mode of ['daylight', 'floodlit'] as const) {
      expect(makeTheme(mode, { tint: 'brume' })).toEqual(makeTheme(mode));
    }
  });

  it('le défaut client est le même que le défaut de la colonne en base', () => {
    const schema = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'backend', 'prisma', 'schema.prisma'), 'utf8');
    expect(schema).toMatch(new RegExp(`backgroundTint\\s+String\\s+@default\\("${DEFAULT_BACKGROUND_TINT}"\\)`));
  });

  // De JOUR seulement : la nuit est plus profonde que le papier de nuit du tournoi, sinon les
  // encres de couleur du site (caisse, tournoi, accents) tombaient sous 4,5:1.
  it('« brume » part du papier du tournoi, de jour', () => {
    expect(BACKGROUND_TINTS.brume.daylight.bg).toBe(TV_BAND_STOPS[1]);
  });

  it('les ambiances sont visuellement distinctes', () => {
    const bgs = TINTS.map((tint) => makeTheme('daylight', { tint }).bg);
    expect(new Set(bgs).size).toBe(TINTS.length);
  });

  it('une ambiance inconnue retombe sur le défaut sans jeter', () => {
    expect(makeTheme('daylight', { tint: 'fuchsia' as BackgroundTint }).bg).toBe(makeTheme('daylight').bg);
  });
});

describe('polices de titrage du club', () => {
  const KEYS: TitleFontKey[] = ['sport', 'classique', 'neon', 'ronde'];

  it('expose exactement les 4 couples du catalogue', () => {
    expect(Object.keys(TITLE_FONTS).sort()).toEqual([...KEYS].sort());
  });

  it('« sport » reproduit exactement le thème actuel', () => {
    expect(makeTheme('daylight', { titleFont: 'sport' })).toEqual(makeTheme('daylight'));
  });

  // PORTÉE : la police du club ne doit jamais toucher l'UI ni les données. fontDisplay en
  // particulier porte des montants en euros dans la caisse (app/admin/encaissement).
  it('chaque couple change fontTitle et fontBrand, jamais fontUI ni fontMono ni fontDisplay', () => {
    const base = makeTheme('daylight');
    for (const key of KEYS) {
      const th = makeTheme('daylight', { titleFont: key });
      expect(th.fontUI).toBe(base.fontUI);
      expect(th.fontMono).toBe(base.fontMono);
      expect(th.fontDisplay).toBe(base.fontDisplay);
      expect(th.fontTitle).toBe(TITLE_FONTS[key].title);
      expect(th.fontBrand).toBe(TITLE_FONTS[key].brand);
    }
  });

  it('chaque couple déclare une pile avec un repli système', () => {
    for (const key of KEYS) {
      expect(TITLE_FONTS[key].title).toMatch(/,/);
      expect(TITLE_FONTS[key].brand).toMatch(/,/);
    }
  });

  it('une police inconnue retombe sur « sport » sans jeter', () => {
    expect(makeTheme('daylight', { titleFont: 'comic' as TitleFontKey }).fontTitle).toBe(TITLE_FONTS.sport.title);
  });
});
