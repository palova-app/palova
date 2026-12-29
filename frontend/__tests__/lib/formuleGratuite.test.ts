import { PLATFORM_FAQ, PLATFORM_CGU, PLATFORM_CGV } from '@/lib/platform/platformContent';
import { HELP_ENTRIES } from '@/lib/admin/helpContent';

// Garde « formule gratuite » (2026-11-29) : plus d'abonnement Palova pour le club. Restes trouvés
// à l'audit du 2026-12-02 (FAQ « qui voit quoi », aide admin du gérant).
const ANCIEN_MODELE = /abonnement palova|club(s)? pilote|club(s)? fondateur|aucune commission|gratuit à vie|palier (gratuit|1|2|3|4)/i;

describe('textes gérant : aucune trace de l’ancien abonnement Palova', () => {
  it('FAQ plateforme', () => {
    for (const e of PLATFORM_FAQ) expect(`${e.question} ${e.answer}`).not.toMatch(ANCIEN_MODELE);
  });
  it('aide de l’espace admin', () => {
    for (const e of HELP_ENTRIES) expect(`${e.question} ${e.answer}`).not.toMatch(ANCIEN_MODELE);
  });
  it('CGU et CGV Palova', () => {
    expect(PLATFORM_CGU).not.toMatch(ANCIEN_MODELE);
    expect(PLATFORM_CGV).not.toMatch(ANCIEN_MODELE);
  });
  it('la FAQ du paiement en ligne cite les 0,10 € par place et le comptoir sans frais', () => {
    const e = PLATFORM_FAQ.find((x) => x.question.startsWith('Comment fonctionne le paiement en ligne'));
    expect(e?.answer).toMatch(/0,10 € de frais de réservation par place/);
    expect(e?.answer).toMatch(/100 % de votre prix/);
    expect(e?.answer).toMatch(/comptoir/);
  });
});
