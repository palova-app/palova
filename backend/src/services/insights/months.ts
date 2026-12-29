import { DateTime } from 'luxon';

/**
 * Fenêtre de mois CONTIGUË, du plus ancien au mois courant inclus.
 *
 * ⚠️ Les mois sans données se comblent à zéro chez l'appelant, ils ne se SAUTENT jamais :
 * deux barres voisines qui seraient juin et décembre feraient lire le creux de l'été comme
 * une continuité. Même règle que `monthWindow` (`frontend/lib/admin/memberInsights.ts`).
 *
 * ⚠️ Le mois se borne au fuseau DU CLUB : le 1er septembre à 00h30 à Paris est encore le
 * 31 août en UTC, et la barre tomberait dans le mois précédent.
 */
export function monthKeys(now: Date, count: number, timezone: string): string[] {
  const n = Math.max(0, Math.trunc(count));
  const fin = DateTime.fromJSDate(now, { zone: timezone }).startOf('month');
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(fin.minus({ months: i }).toFormat('yyyy-MM'));
  return out;
}

/** « sept. » — même écriture que les axes de la fiche membre. */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(new Date(y, m - 1, 1));
}
