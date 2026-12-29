import { render, screen } from '@testing-library/react';
import { RevenuePanel } from '../../../../components/admin/dashboard/RevenuePanel';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { RevenuePayload } from '../../../../lib/admin/insights';

const payload: RevenuePayload = {
  byMonth: [
    { key: '2026-08', label: 'août',  cents: 420000 },
    { key: '2026-09', label: 'sept.', cents: 380000 },
  ],
  averageCents: 400000,
  outstanding: { under30Cents: 12000, under90Cents: 38000, over90Cents: 9000, totalCents: 59000 },
  subscriptionMonthlyCents: 93000,
};

const monter = (data: RevenuePayload = payload) =>
  render(<ThemeProvider><RevenuePanel data={data} /></ThemeProvider>);

describe('RevenuePanel', () => {
  // ⚠️ Une notion, UN chiffre : la tuile « Par mois » et la ligne de repère du graphe portent
  // la même valeur, celle du serveur. Deux moyennes du même objet à 300 px se contrediraient.
  /**
   * ⚠️ La valeur et son « € » sont DEUX nœuds : `StatTile` pose l'unité à part, sans quoi le
   * symbole tombe seul à la ligne dès qu'un montant passe le millier. (`fmtEuros` n'insère par
   * ailleurs aucun séparateur de milliers : « 4000 ».)
   */
  it('la moyenne vient du serveur et n est pas recalculee', () => {
    monter();
    expect(screen.getAllByText('4000').length).toBeGreaterThanOrEqual(1);
  });

  // …et elle reste celle du payload, même si la somme des mois affichés dit autre chose.
  it('n aligne jamais la moyenne sur les mois affiches', () => {
    monter({ ...payload, averageCents: 111100 });
    expect(screen.getByText('1111')).toBeInTheDocument();
  });

  it('nomme l ardoise de plus de 30 jours', () => {
    monter();
    expect(screen.getByText(/dont 470 € depuis plus de 30 jours/i)).toBeInTheDocument();
  });

  it('emmene a la comptabilite pour le detail du mois, et a l encaissement', () => {
    monter();
    expect(screen.getByRole('link', { name: /Comptabilité/ })).toHaveAttribute('href', '/admin/comptabilite');
    expect(screen.getByRole('link', { name: /Encaisser/ })).toHaveAttribute('href', '/admin/encaissement');
  });

  // ⚠️ La ventilation par NATURE vit sur /admin/comptabilite : le tableau de bord montre la
  // tendance et emmène, il ne redit pas le travail de l'autre écran.
  it('ne ventile pas le CA par nature', () => {
    monter();
    for (const mot of [/Carnets/i, /Tournois/i, /Abonnements vendus/i]) {
      expect(screen.queryByText(mot)).toBeNull();
    }
  });

  // ⚠️ Rien à répartir ⇒ pas de barre d'ardoise du tout, jamais une barre vide.
  it('sans ardoise, aucune barre de repartition', () => {
    monter({ ...payload, outstanding: { under30Cents: 0, under90Cents: 0, over90Cents: 0, totalCents: 0 } });
    expect(screen.queryByText(/plus de 90 j/i)).toBeNull();
  });

  it('la variation du mois se compare au mois precedent', () => {
    monter();
    expect(screen.getByText(/vs août/)).toBeInTheDocument();
  });
});
