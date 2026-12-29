/**
 * Le club des parcours navigateur (préprod seulement).
 *
 * ⚠️ `assertE2eResetAllowed` est la SEULE protection contre un effacement en prod : le script de
 * remise à zéro supprime tout ce qui appartient au club `e2e`. `E2E_RESET_ALLOWED=1` n'existe que
 * dans `.env.preprod` — ni la prod ni le dev ne la portent.
 * ⚠️ `.test` est un domaine réservé (RFC 2606) : aucun email ne peut y partir, même hors préprod.
 */
export const E2E = {
  slug: 'e2e',
  clubName: 'Club E2E',
  staffEmail: 'staff@e2e.palova.test',
  player1Email: 'joueur1@e2e.palova.test',
  player2Email: 'joueur2@e2e.palova.test',
  prospectEmail: 'prospect@e2e.palova.test',
  /** 6 caractères pris dans `CODE_ALPHABET` (ni 0, ni 1, ni O, ni I). */
  inviteCode: 'E2ETST',
  courts: ['Terrain E2E 1', 'Terrain E2E 2'] as const,
} as const;

export function assertE2eResetAllowed(env: Record<string, string | undefined>): string {
  if (env.E2E_RESET_ALLOWED !== '1') {
    throw new Error('E2E_RESET_ALLOWED=1 absente : ce script ne tourne qu’en préprod.');
  }
  const password = env.E2E_PASSWORD ?? '';
  if (password.length < 12) throw new Error('E2E_PASSWORD absent ou trop court (12 caractères min).');
  return password;
}
