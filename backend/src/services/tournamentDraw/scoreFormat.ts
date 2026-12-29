/**
 * Formats de match officiels de la FFT (A1 → F). Le format décide COMBIEN de manches
 * sont acceptées et comment elles se nomment — pas de la plausibilité des jeux : un
 * J/A doit pouvoir enregistrer un abandon à 3-1 ou un super tie-break 12-10 sans se
 * battre avec un validateur. Bornes larges 0..99 des deux côtés, manche nulle exclue.
 *
 * `gamesPerSet` et `noAd` sont DESCRIPTIFS (affichage, aide à la saisie) — ils ne
 * durcissent aucune validation. `restMinutes` est le temps de repos réglementaire
 * entre deux matchs d'une même paire : stocké ici, consommé par l'ordonnanceur.
 *
 * Les codes sont plats et non orthogonaux : E et F n'ont pas de variante « point
 * décisif », donc un modèle famille × noAd fabriquerait des E1/F1 inexistants.
 *
 * Miroir frontend : frontend/lib/tournament/scoreFormat.ts (garder les deux alignés — la garde
 * est frontend/__tests__/lib/tournament/scoreFormat.test.ts).
 */

export type ScoreFormatKey =
  | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'D1' | 'D2' | 'E' | 'F';

export type ScoreFormatFamily = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface ScoreFormatSpec {
  key: ScoreFormatKey;
  /** Famille FFT — le sélecteur regroupe les variantes par famille. */
  family: ScoreFormatFamily;
  /** Libellé long, affiché dans les sélecteurs et l'en-tête du tableau. */
  label: string;
  /** Libellé court, pour les chips et l'écran TV. Identique entre variantes. */
  short: string;
  minSets: number;
  maxSets: number;
  /** En-tête de chaque colonne de saisie — autant d'entrées que `maxSets`. */
  setLabels: string[];
  /** Aide sous la manche décisive, ou null si la dernière manche est un set ordinaire. */
  decisiveHint: string | null;
  /** Jeux par set, ou null quand le match entier est un super jeu (format E). */
  gamesPerSet: number | null;
  /** Point décisif (no-ad) : à 40-40, un seul point emporte le jeu. */
  noAd: boolean;
  /** Repos réglementaire entre deux matchs d'une même paire, en minutes. */
  restMinutes: number;
}

const PD = ' avec point décisif';

export const SCORE_FORMATS: Record<ScoreFormatKey, ScoreFormatSpec> = {
  A1: {
    key: 'A1', family: 'A', label: '3 sets à 6 jeux', short: '3 sets à 6',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Set 3'], decisiveHint: null,
    gamesPerSet: 6, noAd: false, restMinutes: 90,
  },
  A2: {
    key: 'A2', family: 'A', label: `3 sets à 6 jeux${PD}`, short: '3 sets à 6',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Set 3'], decisiveHint: null,
    gamesPerSet: 6, noAd: true, restMinutes: 90,
  },
  B1: {
    key: 'B1', family: 'B', label: '2 sets à 6 jeux + super tie-break', short: '2 sets + super TB',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Super TB'], decisiveHint: 'en 10 points',
    gamesPerSet: 6, noAd: false, restMinutes: 60,
  },
  B2: {
    key: 'B2', family: 'B', label: `2 sets à 6 jeux + super tie-break${PD}`, short: '2 sets + super TB',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Super TB'], decisiveHint: 'en 10 points',
    gamesPerSet: 6, noAd: true, restMinutes: 60,
  },
  C1: {
    key: 'C1', family: 'C', label: '2 sets à 4 jeux + super tie-break', short: '2 sets de 4 + super TB',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Super TB'], decisiveHint: 'en 10 points',
    gamesPerSet: 4, noAd: false, restMinutes: 30,
  },
  C2: {
    key: 'C2', family: 'C', label: `2 sets à 4 jeux + super tie-break${PD}`, short: '2 sets de 4 + super TB',
    minSets: 2, maxSets: 3, setLabels: ['Set 1', 'Set 2', 'Super TB'], decisiveHint: 'en 10 points',
    gamesPerSet: 4, noAd: true, restMinutes: 30,
  },
  D1: {
    key: 'D1', family: 'D', label: '1 set de 9 jeux', short: 'Set de 9',
    minSets: 1, maxSets: 1, setLabels: ['Set de 9'], decisiveHint: null,
    gamesPerSet: 9, noAd: false, restMinutes: 30,
  },
  D2: {
    key: 'D2', family: 'D', label: `1 set de 9 jeux${PD}`, short: 'Set de 9',
    minSets: 1, maxSets: 1, setLabels: ['Set de 9'], decisiveHint: null,
    gamesPerSet: 9, noAd: true, restMinutes: 30,
  },
  E: {
    key: 'E', family: 'E', label: 'Super jeu décisif (10 points)', short: 'Super jeu',
    minSets: 1, maxSets: 1, setLabels: ['Super jeu'], decisiveHint: 'en 10 points',
    gamesPerSet: null, noAd: true, restMinutes: 15,
  },
  F: {
    key: 'F', family: 'F', label: '1 set de 4 jeux', short: 'Set de 4',
    minSets: 1, maxSets: 1, setLabels: ['Set de 4'], decisiveHint: null,
    gamesPerSet: 4, noAd: true, restMinutes: 15,
  },
};

/** Ordre d'affichage des familles dans les sélecteurs. */
export const FAMILY_ORDER: ScoreFormatFamily[] = ['A', 'B', 'C', 'D', 'E', 'F'];

/** Étiquette compacte d'une famille, pour les pastilles du sélecteur. */
export const FAMILY_LABEL: Record<ScoreFormatFamily, string> = {
  A: '3 sets à 6',
  B: '2 sets + super TB',
  C: '2 sets de 4 + super TB',
  D: 'Set de 9',
  E: 'Super jeu',
  F: 'Set de 4',
};

export const DEFAULT_SCORE_FORMAT: ScoreFormatKey = 'D2';

/**
 * Famille + point décisif → code FFT. Les familles sans variante (E, F) AVALENT le
 * booléen au lieu de lever : l'appelant n'a pas à connaître la liste des exceptions.
 */
export function formatFor(family: ScoreFormatFamily, noAd: boolean): ScoreFormatKey {
  if (family === 'E' || family === 'F') return family;
  return `${family}${noAd ? '2' : '1'}` as ScoreFormatKey;
}

export function isScoreFormat(v: unknown): v is ScoreFormatKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(SCORE_FORMATS, v);
}

/** Manches saisies → tableau de paires d'entiers, ou `VALIDATION_ERROR`. */
export function validateSets(raw: unknown, format: ScoreFormatKey): number[][] {
  if (!isScoreFormat(format)) throw new Error('VALIDATION_ERROR');
  const spec = SCORE_FORMATS[format];
  if (!Array.isArray(raw) || raw.length < spec.minSets || raw.length > spec.maxSets) {
    throw new Error('VALIDATION_ERROR');
  }
  return raw.map((s) => {
    if (!Array.isArray(s) || s.length !== 2) throw new Error('VALIDATION_ERROR');
    const [a, b] = s as unknown[];
    if (
      !Number.isInteger(a) || !Number.isInteger(b) ||
      (a as number) < 0 || (b as number) < 0 ||
      (a as number) > 99 || (b as number) > 99 ||
      a === b
    ) {
      throw new Error('VALIDATION_ERROR');
    }
    return [a as number, b as number];
  });
}
