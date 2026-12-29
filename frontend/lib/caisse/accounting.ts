import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { isMoneyMethod } from '@/lib/caisse/paymentMethods';
import type { PaymentMethod } from '@/lib/api';

/**
 * Libellé lisible d'un mois : ex. « Juin 2026 ». Déterministe, ne s'exécute pas au niveau
 * module — accepte des nombres year/month (month = 1-based).
 *
 * ⚠️ La capitale est posée ICI, sur la première lettre seulement — jamais par un
 * `textTransform: 'capitalize'` chez l'appelant. Cette propriété capitalise CHAQUE mot, donc
 * une phrase qui contient le mois y gagne des majuscules parasites (« Septembre 2026 · 22
 * Encaissements », observé en capture). Même piège que le « Mercredi 16 Septembre » du
 * panneau d'ouverture.
 */
export function monthLabel(year: number, month: number): string {
  const brut = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return brut.charAt(0).toUpperCase() + brut.slice(1);
}

/** Premier et dernier jour d'un mois sous forme YYYY-MM-DD.
 *  Exemple : monthRange(2026, 6) → { from: "2026-06-01", to: "2026-06-30" } */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${year}-${pad(month)}-01`;
  // Dernier jour : jour 0 du mois suivant
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${pad(month)}-${pad(last)}`;
  return { from, to };
}

const METHOD_LABEL: Partial<Record<PaymentMethod, string>> = {
  CASH: 'Espèces', CARD: 'Carte', TRANSFER: 'Virement', ONLINE: 'En ligne', OTHER: 'Autre',
  VOUCHER: 'Ticket CE', CHEQUE: 'Chèque', CLUB: 'Au club', PACK_CREDIT: 'Carnet', WALLET: 'Porte-monnaie', MEMBER: 'Abo / Membre',
  SUBSCRIPTION: 'Abonnement (auto)',
};

/** Libellé d'une méthode de paiement (clé brute si inconnue). */
export function methodLabel(method: string): string {
  return METHOD_LABEL[method as PaymentMethod] ?? method;
}

/** Formate un montant string API ("52.00") en euros affichables. */
export function fmtAmount(v: string): string {
  return fmtEuros(toCents(v));
}

/** Le mois voisin, `delta` mois plus loin. Gère le passage d'année dans les deux sens. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const zero = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zero / 12), month: (zero % 12) + 1 };
}

/**
 * Sépare les deux familles de `totalsByMethod`.
 *
 * ⚠️ C'est LE point sensible de cette page : la somme de la liste des moyens ne correspondait
 * pas à « Encaissé net » affiché au-dessus (292 € annoncés, 490 € listés au 2026-08-10), parce
 * que la couverture par abonnement et les carnets y étaient mêlés à l'argent. Ce ne sont pas
 * des entrées d'argent : le joueur a payé ailleurs, à un autre moment.
 */
export function splitMethodFamilies(totalsByMethod: Record<string, string>): {
  money: Record<string, string>;
  prepaid: Record<string, string>;
  prepaidCents: number;
} {
  const money: Record<string, string> = {};
  const prepaid: Record<string, string> = {};
  let prepaidCents = 0;
  for (const [method, amount] of Object.entries(totalsByMethod)) {
    if (isMoneyMethod(method)) { money[method] = amount; continue; }
    prepaid[method] = amount;
    prepaidCents += toCents(amount);
  }
  return { money, prepaid, prepaidCents };
}

/**
 * Moyenne par JOUR D'ACTIVITÉ — `null` si le mois est muet.
 *
 * ⚠️ Volontairement rapportée aux jours qui ont bougé, pas aux jours du calendrier : c'est la
 * seule définition qui reste vraie sur un mois en cours (à la moitié du mois, diviser par 30
 * afficherait un club deux fois moins actif qu'il ne l'est). Et c'est exactement la série que
 * le graphe dessine, donc le repère qu'il porte ne peut pas contredire ce qui est écrit.
 */
export function dailyAverageCents(byDay: { date: string; net: string }[], collectedCents: number): number | null {
  if (byDay.length === 0) return null;
  return Math.round(collectedCents / byDay.length);
}

/**
 * Variation entre deux périodes, en pourcentage entier.
 *
 * ⚠️ `null` quand le repère est à zéro, et c'est le point important : « +100 % » sur un mois
 * précédent vide ne veut rien dire (on ne divise pas par zéro), et « +0 % » serait un mensonge.
 * La page n'écrit alors AUCUN pourcentage — mieux vaut le silence qu'un repère faux.
 */
export function deltaPercent(currentCents: number, previousCents: number): number | null {
  if (previousCents <= 0) return null;
  return Math.round(((currentCents - previousCents) / previousCents) * 100);
}

/** « 02/08 » à partir d'une clé ISO — jamais « 08-02 », qui se lit à l'américaine. */
export function dayLabel(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}
