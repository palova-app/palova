/**
 * La TVA d'une recette — module PUR (aucun import, aucun I/O, aucune horloge implicite).
 *
 * ⚠️ LES PRIX DE PALOVA SONT TTC. Les CGV du club le disent en toutes lettres (« Les prix sont
 * indiqués en euros, toutes taxes comprises »), et tout le produit stocke des montants payés.
 * La TVA se DÉDUIT donc du montant encaissé, elle ne s'y ajoute jamais : HT = TTC / (1 + taux).
 * Ajouter la taxe au-dessus ferait annoncer au comptable un chiffre d'affaires supérieur à ce
 * que la caisse a réellement reçu.
 *
 * ⚠️ LE TAUX EST CELUI EN VIGUEUR À LA DATE DE L'OPÉRATION, jamais le taux courant du club.
 * C'est pour ça que les taux sont VERSIONNÉS (une ligne par nature et par date d'effet) plutôt
 * que figés sur chaque paiement : un club qui corrige son taux en 2027 ne doit pas réécrire la
 * TVA de 2026 — un export déjà remis au comptable ne change jamais de valeur. Et aucun des
 * quinze chemins de création de paiement n'a eu à être touché.
 */

/** Un taux, et la date à partir de laquelle il s'applique. */
export interface VatRateRow {
  nature: string;
  /** En pourcentage : 20 pour 20 %, 5.5 pour 5,5 %. */
  rate: number;
  startsAt: Date;
}

export interface VatSplit {
  /** Hors taxes, en centimes. */
  netCents: number;
  /** La taxe, en centimes. */
  vatCents: number;
  /** Toutes taxes comprises — toujours exactement le montant encaissé. */
  grossCents: number;
  /** `null` quand aucun taux n'était en vigueur : on ne devine pas. */
  rate: number | null;
}

/**
 * Le taux en vigueur pour une nature à une date donnée, ou `null` s'il n'y en avait aucun.
 *
 * ⚠️ `null` n'est PAS zéro. « Pas de taux renseigné » et « exonéré à 0 % » sont deux états
 * différents : le premier doit se voir dans l'export comme une ligne à corriger, le second est
 * une décision du club. Les confondre ferait passer un oubli pour une exonération.
 */
export function rateInForce(rows: readonly VatRateRow[], nature: string, at: Date): number | null {
  let best: VatRateRow | null = null;
  for (const r of rows) {
    if (r.nature !== nature) continue;
    if (r.startsAt.getTime() > at.getTime()) continue;
    if (!best || r.startsAt.getTime() > best.startsAt.getTime()) best = r;
  }
  return best ? best.rate : null;
}

/**
 * Décompose un montant TTC encaissé.
 *
 * ⚠️ `grossCents` est rendu tel quel et `netCents` en est DÉDUIT : c'est la taxe qui absorbe
 * l'arrondi, jamais le total. Sans ça, la somme des HT + TVA d'un export ne retomberait pas sur
 * l'encaissé de la caisse, et le comptable chercherait le centime manquant.
 */
export function splitVat(grossCents: number, rate: number | null): VatSplit {
  const gross = Math.round(grossCents);
  if (rate === null || !Number.isFinite(rate) || rate <= 0) {
    return { netCents: gross, vatCents: 0, grossCents: gross, rate: rate === null ? null : rate };
  }
  const net = Math.round(gross / (1 + rate / 100));
  return { netCents: net, vatCents: gross - net, grossCents: gross, rate };
}

/** Un taux est-il recevable ? 0 à 100, au dixième de point (les taux français : 20 / 10 / 5,5 / 2,1). */
export function isValidVatRate(rate: unknown): rate is number {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return false;
  if (rate < 0 || rate > 100) return false;
  return Math.round(rate * 10) === rate * 10;
}
