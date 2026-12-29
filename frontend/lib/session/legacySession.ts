/**
 * Bascule d'une session ouverte par l'ANCIEN site (cookie `token` écrit en JavaScript) vers le
 * cookie HttpOnly (spec 2026-09-30). Décision pure, testée à part ; `proxy.ts` l'applique.
 *
 * Règle : un ancien `token` présent l'emporte TOUJOURS — c'est la session que la personne
 * voyait en dernier. Valide → il devient `pv_session` ; mort → on l'efface. Un backend
 * injoignable ne décide de rien : on retentera à la page suivante plutôt que de déconnecter.
 */
export type LegacyDecision = { action: 'none' } | { action: 'drop' } | { action: 'promote'; token: string };

export async function legacyUpgrade(
  legacyToken: string | null,
  isValid: (token: string) => Promise<boolean>,
): Promise<LegacyDecision> {
  if (!legacyToken) return { action: 'none' };
  try {
    return (await isValid(legacyToken)) ? { action: 'promote', token: legacyToken } : { action: 'drop' };
  } catch {
    return { action: 'none' };
  }
}
