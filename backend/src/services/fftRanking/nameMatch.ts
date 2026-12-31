import { fftNormalize } from './nameKey';

/** Au plus autant de fiches proposées quand le nom exact n'existe pas : au-delà, on ne choisit plus, on devine. */
export const FFT_NEAR_MAX = 5;

const compact = (s: string) => s.replace(/ /g, '');
const words = (s: string) => s.split(' ').filter(Boolean);

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Nom composé dont une partie manque (« Dupuis » / « Dupuis Martinez »), ou une lettre de travers. */
function close(a: string, b: string): boolean {
  const [wa, wb] = [words(a), words(b)];
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (short.length < long.length && short.every((w) => long.includes(w)) && short.some((w) => w.length >= 3)) return true;
  const [ca, cb] = [compact(a), compact(b)];
  return Math.min(ca.length, cb.length) >= 5 && distance(ca, cb) <= 1;
}

/** Diminutif : « Alex » / « Alexandre ». */
const shortened = (a: string, b: string) => Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));

/**
 * Deux noms simplifiés peuvent-ils être la même personne ? ⚠️ Le nom OU le prénom doit être
 * exact : c'est aussi la limite de ce qu'un joueur peut s'attribuer (`confirm` la revérifie).
 */
export function isNearFftName(own: string, other: string): boolean {
  const [l, f] = own.split('|');
  const [l2, f2] = other.split('|');
  if (!l || !f || !l2 || !f2 || own === other) return false;
  if (l === f2 && f === l2) return true; // nom et prénom inversés
  const sameLast = compact(l) === compact(l2);
  const sameFirst = compact(f) === compact(f2);
  if (sameLast) return sameFirst || close(f, f2) || shortened(f, f2);
  return sameFirst && close(l, l2);
}

/** Filtre large pour la base ; `isNearFftName` tranche ensuite. */
export function nearNameFilters(own: string): Record<string, unknown>[] {
  const [l, f] = own.split('|');
  if (!l || !f) return [];
  return [
    { nameKey: `${f}|${l}` },
    { nameKey: { startsWith: `${l}|` } },
    { AND: [{ nameKey: { startsWith: l[0] } }, { nameKey: { endsWith: `|${f}` } }] },
    ...words(l).filter((w) => w.length >= 3).map((w) => ({ AND: [{ nameKey: { contains: w } }, { nameKey: { endsWith: `|${f}` } }] })),
  ];
}

/**
 * La ligue FFT correspond-elle à la région d'un club ? ⚠️ Le fichier coupe les noms longs
 * (« PROVENCE ALPES CO... »), d'où la comparaison par le début.
 */
export function leagueMatchesRegion(league: string, region: string): boolean {
  const l = fftNormalize(league.replace(/\./g, ' '));
  const r = fftNormalize(region).replace(/^la /, '');
  if (l.length < 4 || r.length < 4) return false;
  if (l.startsWith('reunion')) return r === 'reunion' || r === 'mayotte';
  return l.startsWith(r) || r.startsWith(l);
}
