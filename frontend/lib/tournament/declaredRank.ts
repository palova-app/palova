import type { DeclaredRank, FftSheet, LeaderboardMe, RatingPoint } from '@/lib/api';
import { fftLeagueLabel, fftMonthLabel } from './fftRanking';

/** Les mois de `from` à `to` compris, du plus récent au plus ancien (`AAAA-MM`). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = to.split('-').map(Number);
  for (let month = to; month >= from; ) {
    out.push(month);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
    month = `${y}-${String(m).padStart(2, '0')}`;
  }
  return out;
}

/** « 7 982 », « 7982e » ou « 7.982 » recopiés depuis un téléphone. `null` = illisible. */
export function parseRank(input: string): number | null {
  const digits = input.trim().replace(/(er|e|ème)$/i, '').replace(/[\s.  ]/g, '');
  const n = /^\d{1,7}$/.test(digits) ? Number(digits) : 0;
  return n >= 1 ? n : null;
}

const places = (n: number) => `${n.toLocaleString('fr-FR')} place${n > 1 ? 's' : ''}`;

/** Depuis la saisie d'avant. Un rang qui baisse en nombre est une progression. */
export function rankChange(before: number, after: number): { text: string; trend: 'up' | 'down' | 'same' } {
  if (before === after) return { text: 'stable', trend: 'same' };
  return before > after
    ? { text: `▲ ${places(before - after)} gagnée${before - after > 1 ? 's' : ''}`, trend: 'up' }
    : { text: `▼ ${places(after - before)} perdue${after - before > 1 ? 's' : ''}`, trend: 'down' };
}

export function goalSentence(rank: number | null, goal: number): string {
  if (rank === null) return 'Saisissez votre rang pour voir le chemin qui reste.';
  return rank <= goal ? 'Objectif atteint, bravo !' : `Encore ${places(rank - goal)} à gagner.`;
}

/** Ma place dans le club en une ligne, ou ce qu'il manque pour y entrer. */
export function clubPlace(me: LeaderboardMe, total: number): string {
  if (me.ranked && me.rank != null) return `${placeLabel(me.rank)} sur ${total.toLocaleString('fr-FR')} au classement du club`;
  if (!me.optedIn) return 'Entrer dans le classement du club';
  if (me.matchesToGo > 0) return `Encore ${me.matchesToGo} match${me.matchesToGo > 1 ? 's' : ''} pour être classé au club`;
  return 'Voir le classement du club';
}

/** Mes rangs mois par mois : ceux du classement FFT chargé l'emportent sur ceux que j'ai recopiés. */
export function mergeRanks(declared: DeclaredRank[], official: DeclaredRank[]): DeclaredRank[] {
  const known = new Set(official.map((r) => r.month));
  return [...declared.filter((r) => !known.has(r.month)), ...official].sort((a, b) => a.month.localeCompare(b.month));
}

/** « 1er », « 7 982e » : une place dans un classement ou un tournoi. */
export const placeLabel = (n: number) => `${n.toLocaleString('fr-FR')}${n === 1 ? 'er' : 'e'}`;

export interface RankFigure { label: string; value: string; note?: string; trend?: 'up' | 'down' }
export interface RankLine { label: string; rank: number; total: number; note?: string }

/**
 * Les chiffres de ma fiche FFT. ⚠️ Un chiffre sans source n'a pas de case : ni tiret, ni zéro.
 * Sans classement chargé, il reste ce que j'ai recopié, et il est dit « déclaré ».
 */
export function rankFigures(declared: DeclaredRank[], sheet: FftSheet | null): RankFigure[] {
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('fr-FR')}`;
  const moved = (n: number): RankFigure => ({ label: 'Places ce mois-ci', value: signed(n), trend: n > 0 ? 'up' : n < 0 ? 'down' : undefined });
  if (sheet) {
    return [
      { label: 'Rang en France', value: placeLabel(sheet.rank), note: fftMonthLabel(sheet.month) },
      ...(sheet.points ? [{ label: 'Points', value: sheet.points.toLocaleString('fr-FR') }] : []),
      ...(/^[+-]?\d+$/.test(sheet.evolution) ? [moved(Number(sheet.evolution))] : []),
      ...(sheet.best ? [{ label: 'Meilleur classement', value: placeLabel(sheet.best.rank), note: fftMonthLabel(sheet.best.month) }] : []),
      { label: 'Tournois comptés', value: String(sheet.tournaments) },
    ];
  }
  const last = declared[declared.length - 1], before = declared[declared.length - 2];
  if (!last) return [];
  const best = declared.reduce((a, b) => (b.rank < a.rank ? b : a));
  const following = before && monthsBetween(before.month, last.month).length === 2;
  return [
    { label: 'Rang déclaré', value: placeLabel(last.rank), note: fftMonthLabel(last.month) },
    ...(following ? [moved(before.rank - last.rank)] : []),
    ...(before ? [{ label: 'Meilleur rang saisi', value: placeLabel(best.rank), note: fftMonthLabel(best.month) }] : []),
  ];
}

/** Mes places, du plus large au plus proche. */
export function rankLines(sheet: FftSheet | null, club: { name: string; me: LeaderboardMe | null; total: number } | null): RankLine[] {
  return [
    ...(sheet ? [
      { label: 'En France', rank: sheet.rank, total: sheet.total, note: 'classement FFT' },
      { label: fftLeagueLabel(sheet.league.name), rank: sheet.league.rank, total: sheet.league.total, note: 'classement FFT, ligue' },
      ...sheet.clubs.map((c) => ({ label: c.name, rank: c.rank, total: c.total, note: 'rang FFT, parmi les membres retrouvés' })),
    ] : []),
    ...(club?.me?.ranked && club.me.rank != null ? [{ label: club.name, rank: club.me.rank, total: club.total, note: 'niveau Palova' }] : []),
  ];
}

/** Le niveau en vigueur à une date : celui du dernier match joué avant elle. */
function levelAt(points: RatingPoint[], iso: string): number | null {
  const past = points.filter((p) => p.playedAt < iso).sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  return past.length ? past[past.length - 1].level : null;
}

/** Niveau et rang lus ensemble, entre mes deux dernières saisies. `null` s'il manque un côté. */
export function bothSides(ranks: DeclaredRank[], points: RatingPoint[]): string | null {
  if (ranks.length < 2 || points.length === 0) return null;
  const [before, last] = ranks.slice(-2);
  const then = levelAt(points, `${before.month}-01`), now = levelAt(points, '9999');
  if (then === null || now === null) return null;
  // Au dixième, comme le niveau affiché : sinon la phrase contredirait le chiffre.
  const level = Math.sign(Math.round(now * 10) - Math.round(then * 10));
  const rank = Math.sign(before.rank - last.rank);
  if (level > 0 && rank > 0) return 'Vous progressez des deux côtés du filet.';
  if (level > 0 && rank < 0) return 'Votre niveau monte, votre rang n’a pas encore suivi.';
  if (level < 0 && rank > 0) return 'Votre rang monte, mais votre niveau a baissé.';
  if (level < 0 && rank < 0) return 'Votre niveau et votre rang reculent ensemble.';
  return null;
}

export interface SeasonPoint { x: number; y: number; value: number; iso: string }

/**
 * Les deux courbes sur le MÊME axe de temps (douze mois), chacune à son échelle : x et y de 0 à 1,
 * y = 0 en haut. Monter = progresser des deux côtés, donc le petit rang est en haut.
 */
export function season(ranks: DeclaredRank[], points: RatingPoint[], now: Date): { rank: SeasonPoint[]; level: SeasonPoint[] } {
  const end = now.getTime();
  const all = [
    ...ranks.map((r) => ({ iso: `${r.month}-01`, value: r.rank, rank: true })),
    ...points.map((p) => ({ iso: p.playedAt, value: p.level, rank: false })),
  ].map((p) => ({ ...p, t: new Date(p.iso).getTime() })).filter((p) => p.t <= end && p.t >= end - 366 * 86_400_000)
    .sort((a, b) => a.t - b.t);
  if (all.length === 0) return { rank: [], level: [] };
  const start = all[0].t, span = Math.max(1, end - start);
  const lane = (rank: boolean): SeasonPoint[] => {
    const mine = all.filter((p) => p.rank === rank);
    const min = Math.min(...mine.map((p) => p.value)), max = Math.max(...mine.map((p) => p.value));
    return mine.map((p) => {
      const up = max === min ? 0.5 : (p.value - min) / (max - min);
      return { iso: p.iso, value: p.value, x: (p.t - start) / span, y: rank ? up : 1 - up };
    });
  };
  return { rank: lane(true), level: lane(false) };
}
