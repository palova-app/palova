import type { FftRankingMeta } from '../api';

/** Au-delà, la date du classement porte « ancien » (le rang reste affiché). */
export const FFT_STALE_AFTER_DAYS = 60;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function fftMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function fftDateLabel(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d === 1 ? '1er' : d} ${SHORT[m - 1]}`;
}

/** Date affichée : la publication OFFICIELLE si connue, sinon la date du fichier — jamais une estimation. */
function shownDate(meta: FftRankingMeta): { iso: string; official: boolean } {
  return meta.publishedOfficial || !meta.exportedAt
    ? { iso: meta.publishedAt, official: true }
    : { iso: meta.exportedAt, official: false };
}

export function isFftStale(meta: FftRankingMeta, now: Date): boolean {
  const days = (now.getTime() - new Date(`${shownDate(meta).iso}T00:00:00`).getTime()) / 86_400_000;
  return days > FFT_STALE_AFTER_DAYS;
}

/** « Classement d’août 2026 · publié le 4 août » — un rang sans date se lit comme actuel. */
export function fftFreshnessLabel(meta: FftRankingMeta, now: Date): string {
  const d = shownDate(meta);
  const month = fftMonthLabel(meta.month);
  const of = /^[aeiouéèêh]/i.test(month) ? 'd’' : 'de ';
  const base = `Classement ${of}${month} · ${d.official ? 'publié le' : 'fichier du'} ${fftDateLabel(d.iso)}`;
  return isFftStale(meta, now) ? `${base} · ancien` : base;
}

/** ⚠️ Sens supposé : « +12 » = monté de 12 places. Seul endroit à retourner si c'est l'inverse. */
export function fftEvolutionLabel(evo: string): string {
  if (evo === '=') return 'stable';
  const m = evo.match(/^([+-])(\d+)$/);
  if (!m) return '';
  const n = Number(m[2]);
  return `${m[1] === '+' ? '↑' : '↓'} ${n} place${n > 1 ? 's' : ''}`;
}

/** Le fichier source écrit les ligues en capitales et coupe les plus longues. Inconnue : telle quelle. */
const LEAGUES: Record<string, string> = {
  'OCCITANIE': 'Occitanie', 'PROVENCE ALPES CO...': 'Provence-Alpes-Côte d’Azur', 'NOUVELLE AQUITAINE': 'Nouvelle-Aquitaine',
  'ILE DE FRANCE': 'Île-de-France', 'AUVERGNE RHONE-AL...': 'Auvergne-Rhône-Alpes', 'HAUTS DE FRANCE': 'Hauts-de-France',
  'PAYS DE LA LOIRE': 'Pays de la Loire', 'CENTRE VAL DE LOIRE': 'Centre-Val de Loire', 'REUNION - MAYOTTE': 'Réunion - Mayotte',
  'BOURGOGNE FRANCH...': 'Bourgogne-Franche-Comté', 'GRAND EST': 'Grand Est', 'BRETAGNE': 'Bretagne',
  'GUADELOUPE ST MAR...': 'Guadeloupe - Saint-Martin', 'MARTINIQUE': 'Martinique', 'NORMANDIE': 'Normandie', 'CORSE': 'Corse',
  'Z-DIVERS FFT': 'Autres (FFT)', 'GUYANE': 'Guyane', 'NOUVELLE CALEDONIE': 'Nouvelle-Calédonie',
};
export const fftLeagueLabel = (league: string): string => LEAGUES[league] ?? league;

/** Les points d'une courbe `w`×`h` ; monter = progresser, donc le PETIT rang est en haut. */
export function fftTrendPoints(ranks: number[], w: number, h: number): [number, number][] {
  if (ranks.length < 2) return [];
  const min = Math.min(...ranks), max = Math.max(...ranks);
  return ranks.map((r, i) => [(i * w) / (ranks.length - 1), max === min ? h / 2 : ((r - min) * h) / (max - min)]);
}

/** La ligne principale ne se lit jamais seule : « 1 212e » sans son nom ne veut rien dire. */
export function fftRankSentence(rank: number): string {
  return `${fftRankLabel(rank)} au classement FFT`;
}

export function fftRankLabel(rank: number): string {
  return `${rank.toLocaleString('fr-FR')}${rank === 1 ? 'er' : 'e'}`;
}
