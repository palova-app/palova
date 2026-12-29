// Miroir de backend/src/services/tournamentDraw/scoreFormat.ts — garder les deux
// alignés. La garde est le test « alignement avec le registre backend » dans
// frontend/__tests__/lib/tournament/scoreFormat.test.ts, qui lit le fichier backend et compare les clés.
// Le frontend ne valide pas à la place du serveur : il s'en sert pour dessiner le bon
// nombre de colonnes de saisie et nommer la manche décisive.

export type ScoreFormatKey =
  | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'D1' | 'D2' | 'E' | 'F';

export type ScoreFormatFamily = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface ScoreFormatSpec {
  key: ScoreFormatKey;
  family: ScoreFormatFamily;
  label: string;
  short: string;
  minSets: number;
  maxSets: number;
  setLabels: string[];
  decisiveHint: string | null;
  gamesPerSet: number | null;
  noAd: boolean;
  restMinutes: number;
}

const PD = ' avec point décisif';

export const DEFAULT_SCORE_FORMAT: ScoreFormatKey = 'D2';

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

/** Ordre d'affichage dans les sélecteurs plats (création de tournoi). */
export const SCORE_FORMAT_ORDER: ScoreFormatKey[] = [
  'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E', 'F',
];

/** Ordre d'affichage des familles dans le sélecteur du J/A. */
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

/**
 * Famille + point décisif → code FFT. Les familles sans variante (E, F) AVALENT le
 * booléen : l'appelant n'a pas à connaître la liste des exceptions.
 */
export function formatFor(family: ScoreFormatFamily, noAd: boolean): ScoreFormatKey {
  if (family === 'E' || family === 'F') return family;
  return `${family}${noAd ? '2' : '1'}` as ScoreFormatKey;
}

function spec(k: ScoreFormatKey | null | undefined): ScoreFormatSpec {
  return SCORE_FORMATS[k as ScoreFormatKey] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
}

/** En-têtes des colonnes de saisie du format. */
export function setColumns(k: ScoreFormatKey | null | undefined): string[] {
  return spec(k).setLabels;
}

export function formatLabel(k: ScoreFormatKey | null | undefined): string {
  return spec(k).label;
}

export function formatShort(k: ScoreFormatKey | null | undefined): string {
  return spec(k).short;
}

/** Nombre minimal de manches qu'un score complet doit porter (le serveur refuse en dessous). */
export function minSets(k: ScoreFormatKey | null | undefined): number {
  return spec(k).minSets;
}

/** Aide de la manche décisive (« en 10 points »), ou null. */
export function decisiveHint(k: ScoreFormatKey | null | undefined): string | null {
  return spec(k).decisiveHint;
}

/** Temps de repos réglementaire en clair : 90 → « 1 h 30 », 30 → « 30 min ». */
export function restLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m}`;
}
