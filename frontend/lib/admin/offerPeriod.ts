/** Prix d'une période facturée, distinct d'un équivalent mensuel. */
export function planPriceSuffix({ periodMonths }: { periodMonths?: number }): string {
  if (!periodMonths || periodMonths < 1) return '/ période';
  return periodMonths === 1 ? '/ mois' : `/ ${periodMonths} mois`;
}
