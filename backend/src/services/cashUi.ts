/** Déploiement par club, indépendant des permissions métier. Absence/erreur => ancien écran. */
export function cashUiFlags(clubId: string) {
  let value: Record<string, unknown> = {};
  try { value = JSON.parse(process.env.PALOVA_CASH_UI ?? '{}')?.[clubId] ?? {}; } catch { /* désactivé */ }
  return { common: value?.common === true, sales: value?.sales === true, day: value?.day === true };
}
