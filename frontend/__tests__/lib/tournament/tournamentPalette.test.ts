import fs from 'fs';
import path from 'path';
import {
  DEFAULT_PALETTE, PALETTE_KEYS, TOURNOI_PALETTES, resolvePalette, resolvePaletteKey,
} from '@/lib/tournament/tournamentPalette';
import { LIVE, GOLD, notionInk, signatureMark, tintsFor } from '@/lib/tournament/tournamentTheme';
import { ACCENTS, BACKGROUND_TINTS, contrastRatio, inkOn, relativeLuminance } from '@/lib/theme/theme';

const MODES = ['daylight', 'floodlit'] as const;
const grounds = (mode: 'daylight' | 'floodlit') =>
  Object.values(BACKGROUND_TINTS).flatMap((amb) => [amb[mode].bg, amb[mode].surface]);

const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const c = max - min;
  if (c === 0) return 0;
  const h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return ((h * 60) + 360) % 360;
};
const ecart = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, 360 - d); };

/** Les deux seules paires autorisées à se rapprocher — voir la garde qui les explique. */
const TOLERE = new Set(['seed~gold', 'seed~danger']);

describe('alignement avec le registre backend', () => {
  /**
   * ⚠️ **Le backend ne connaît QUE les clés** — aucun hex ne s'y trouve, et c'est délibéré :
   * les couleurs et leurs mesures vivent ici, le serveur n'en a besoin que pour refuser une clé
   * inconnue. Le seul contrat partagé est donc cette liste, et c'est elle qu'on garde.
   */
  it('porte exactement les mêmes clés que le backend', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'tournamentDraw', 'tournamentPalette.ts'),
      'utf8',
    );
    const union = src.match(/export type TournamentPaletteKey =([\s\S]*?);/);
    expect(union).not.toBeNull();
    const backendKeys = [...union![1].matchAll(/'([A-Z]+)'/g)].map((m) => m[1]).sort();
    expect(backendKeys.length).toBeGreaterThan(1);
    expect(Object.keys(TOURNOI_PALETTES).sort()).toEqual(backendKeys);
  });

  it('porte le même défaut que le backend', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'tournamentDraw', 'tournamentPalette.ts'),
      'utf8',
    );
    const def = src.match(/DEFAULT_TOURNAMENT_PALETTE: TournamentPaletteKey = '([A-Z]+)'/);
    expect(def).not.toBeNull();
    expect(DEFAULT_PALETTE).toBe(def![1]);
  });
});

describe('resolvePalette', () => {
  /**
   * ⚠️ Un tournoi créé avant le 2026-09-22 n'a pas de palette, et une clé inconnue peut arriver
   * d'une base plus récente que le déploiement. Les deux retombent sur le défaut — jamais sur un
   * écran sans couleur.
   */
  it('retombe sur le défaut pour null, vide et inconnu', () => {
    for (const v of [null, undefined, '', 'TURQUOISE']) {
      expect(resolvePalette(v)).toBe(TOURNOI_PALETTES[DEFAULT_PALETTE]);
      expect(resolvePaletteKey(v)).toBe(DEFAULT_PALETTE);
    }
  });

  it('rend la palette demandée quand elle existe', () => {
    for (const k of PALETTE_KEYS) expect(resolvePaletteKey(k)).toBe(k);
  });
});

describe('chaque palette est mesurée', () => {
  /**
   * ⚠️ **La garde qui autorise le choix.** Offrir une couleur au juge-arbitre n'a de sens que si
   * TOUTES celles qu'on lui offre tiennent — sur les 4 ambiances de club × 2 modes, en encre
   * comme en aplat. Une palette ajoutée sans passer ici rendrait un écran illisible chez un club
   * qu'on ne verra jamais.
   */
  it.each(PALETTE_KEYS)('%s : chaque teinte écrit un nombre lisible et porte une pastille', (k) => {
    const t = tintsFor(TOURNOI_PALETTES[k]);
    for (const tint of Object.values(t)) {
      for (const mode of MODES) {
        const ink = notionInk(mode, tint);
        for (const g of grounds(mode)) expect(contrastRatio(ink, g)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(inkOn(tint), tint)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(PALETTE_KEYS)('%s : sa couleur de tête se VOIT et porte une encre', (k) => {
    // Même exigence que pour le défaut : une MARQUE, pas une encre assombrie (cf. `signatureMark`).
    for (const mode of MODES) {
      const mark = signatureMark(mode, TOURNOI_PALETTES[k].signature);
      for (const g of grounds(mode)) expect(contrastRatio(mark, g)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(inkOn(mark), mark)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(PALETTE_KEYS)('%s : ses teintes ne se confondent pas entre elles', (k) => {
    /**
     * ⚠️ **C'est CETTE garde qui limite le catalogue à trois, et il faut le savoir avant d'en
     * proposer une quatrième.** Le vert « en cours », l'or du podium et le corail des forfaits
     * appartiennent à tout Palova et ne bougent jamais ; la couleur de tête, « prêt » et
     * « terrain » doivent donc se loger dans ce qui reste. Mesuré et écarté : un sarcelle vient
     * se coller au vert d'un côté et au bleu de l'autre, un cuivre à l'ambre et au corail.
     *
     * `bye` est exclu : c'est une ardoise désaturée, sa teinte n'a pas de sens perceptif.
     *
     * ⚠️ **DEUX paires sont tolérées, nommément, et c'est un choix — pas un renoncement.**
     * L'ambre des têtes de série vit dans le coin chaud avec l'or (10°) et le corail (20°),
     * et ça tient parce qu'aucune des trois ne partage jamais une surface avec une autre :
     * l'or ne paraît QUE sur le podium, la finale et les points du vainqueur ; le corail QUE
     * sur une alerte ou une erreur (un forfait s'écrit en encre atténuée, pas en corail) ;
     * l'ambre QUE sur un rang de série. Les confondre demanderait de les voir côte à côte.
     *
     * ⚠️ La liste est CLOSE et vérifiée juste en dessous : une palette qui rapprocherait deux
     * autres teintes doit échouer ici, pas s'ajouter à la tolérance.
     */
    const t = tintsFor(TOURNOI_PALETTES[k]);
    const nommees: [string, string][] = [
      ['signature', t.signature], ['live', t.live], ['ready', t.ready],
      ['court', t.court], ['seed', t.seed], ['gold', t.gold], ['danger', t.danger],
    ];
    const tolere = TOLERE;
    for (let i = 0; i < nommees.length; i += 1) {
      for (let j = i + 1; j < nommees.length; j += 1) {
        const paire = `${nommees[i][0]}~${nommees[j][0]}`;
        if (tolere.has(paire)) continue;
        const d = ecart(hue(nommees[i][1]), hue(nommees[j][1]));
        expect({ paire, ok: d >= 22 }).toEqual({ paire, ok: true });
      }
    }
  });

  it('la liste des paires tolérées est CLOSE', () => {
    /**
     * ⚠️ Sans ça, la tolérance deviendrait la porte par laquelle chaque nouvelle palette ferait
     * passer son propre rapprochement. Ces deux-là sont héritées et justifiées ; toute autre
     * doit faire rougir la garde du dessus.
     */
    expect([...TOLERE].sort()).toEqual(['seed~danger', 'seed~gold']);
  });

  it('la garde ci-dessus n’est pas vide : un sarcelle se collerait au terrain', () => {
    /**
     * Non-vacuité, avec la palette réellement essayée puis écartée : une couleur de tête
     * sarcelle (`#0d6b66`) tombe **exactement** sur la teinte du terrain, et à 23° du vert
     * « en cours » — coincée entre les deux, elle n'avait aucune place.
     */
    expect(ecart(hue('#0d6b66'), hue(TOURNOI_PALETTES.BLEU.court))).toBeLessThan(22);
    expect(ecart(hue('#0d6b66'), hue(LIVE))).toBeLessThan(30);
  });

  it('les trois couleurs du PRODUIT ne dépendent d’aucune palette', () => {
    /**
     * ⚠️ Le vert « en cours » est déjà la pastille `LiveDot` et le « soldé » de la Caisse ;
     * l'or se lit sans légende ; le corail est le danger partout. Les faire varier obligerait à
     * réapprendre d'un tournoi à l'autre — c'est précisément ce que la palette ne doit PAS faire.
     */
    for (const k of PALETTE_KEYS) {
      const t = tintsFor(TOURNOI_PALETTES[k]);
      expect(t.live).toBe(LIVE);
      expect(t.gold).toBe(GOLD);
      expect(t.danger).toBe(ACCENTS.coral);
    }
  });

  it('les couleurs de tête sont bien DISTINCTES d’une palette à l’autre', () => {
    // Sinon le choix n'en serait pas un.
    const heads = PALETTE_KEYS.map((k) => hue(TOURNOI_PALETTES[k].signature));
    for (let i = 0; i < heads.length; i += 1) {
      for (let j = i + 1; j < heads.length; j += 1) expect(ecart(heads[i], heads[j])).toBeGreaterThanOrEqual(40);
    }
  });

  it('chaque palette a un libellé lisible par un humain', () => {
    for (const k of PALETTE_KEYS) {
      expect(TOURNOI_PALETTES[k].label.length).toBeGreaterThan(2);
      // Le libellé n'est pas la clé : « Bleu », pas « BLEU ».
      expect(TOURNOI_PALETTES[k].label).not.toBe(k);
    }
  });

  it('aucune teinte n’est un gris (sauf l’exempt, qui en est un exprès)', () => {
    for (const k of PALETTE_KEYS) {
      const p = TOURNOI_PALETTES[k];
      for (const [nom, c] of Object.entries(p)) {
        if (nom === 'label' || nom === 'bye') continue;
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
        expect({ k, nom, chroma: Math.max(r, g, b) - Math.min(r, g, b) >= 40 })
          .toEqual({ k, nom, chroma: true });
      }
      expect(relativeLuminance(p.signature)).toBeLessThan(0.35);
    }
  });
});
