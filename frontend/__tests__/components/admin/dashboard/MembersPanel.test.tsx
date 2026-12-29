import { render, screen } from '@testing-library/react';
import { MembersPanel } from '../../../../components/admin/dashboard/MembersPanel';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { MembersPayload } from '../../../../lib/admin/insights';

const JOUR = 86_400_000;
const payload: MembersPayload = {
  young: false, lostCount: 3, newThisMonth: 4, activeMembers90d: 128,
  churned: [{
    userId: 'u1', firstName: 'Adam', lastName: 'Bernard',
    visits: 24, lastMs: Date.now() - 47 * JOUR, ratePerMonth: 3.4, perMonthCents: 6000,
  }],
  playedByMonth: [
    { key: '2026-08', label: 'août', players: 90 },
    { key: '2026-09', label: 'sept.', players: 96 },
  ],
  subscriptions: { activeCount: 31, monthlyRevenueCents: 93000, expiringSoonCount: 5 },
  cancelRate: 0.08, noShowCount: 2,
};

const monter = (data: MembersPayload = payload) =>
  render(<ThemeProvider><MembersPanel data={data} /></ThemeProvider>);

describe('MembersPanel', () => {
  // ⚠️ Le chiffre qui fait décrocher le téléphone vient AVANT la liste.
  it('annonce le total avant la liste', () => {
    monter();
    expect(screen.getByText(/1 membre a décroché/i)).toBeInTheDocument();
    // `fmtEuros` n'écrit pas les décimales d'un montant rond — même convention que les tuiles.
    expect(screen.getByText(/60 € par mois/)).toBeInTheDocument();
    expect(screen.getByText(/60 € \/ mois/)).toBeInTheDocument();
  });

  it('accorde le pluriel', () => {
    monter({
      ...payload,
      churned: [payload.churned[0], { ...payload.churned[0], userId: 'u2', firstName: 'Inès' }],
    });
    expect(screen.getByText(/2 membres ont décroché/i)).toBeInTheDocument();
  });

  it('chaque decrocheur emmene a sa fiche, avec son rythme d avant', () => {
    monter();
    expect(screen.getByRole('link', { name: /Adam Bernard/ })).toHaveAttribute('href', '/admin/members/u1');
    expect(screen.getByText(/3,4 × par mois/)).toBeInTheDocument();
    expect(screen.getByText(/il y a 47 j/)).toBeInTheDocument();
  });

  // ⚠️ Un club trop jeune ne nomme personne : il DIT qu'il lui manque du recul, plutôt que
  // d'envoyer le gérant appeler des gens qui n'ont rien fait.
  it('un club jeune explique pourquoi il ne nomme personne', () => {
    monter({ ...payload, young: true, churned: [] });
    expect(screen.getByText(/pas encore assez de recul/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Adam Bernard/ })).toBeNull();
  });

  it('sans decrocheur, le panneau le dit au lieu de se taire', () => {
    monter({ ...payload, churned: [] });
    expect(screen.getByText(/Personne n’a décroché/i)).toBeInTheDocument();
  });

  /**
   * ⚠️ « Ont joué » et « membres actifs 90 j » sont DEUX notions, et portent deux noms : la
   * seconde est le chiffre de la facturation Palova, bien plus large. Deux chiffres voisins
   * sous le même nom se liraient comme une erreur.
   */
  it('distingue « ont joue » de « membres actifs »', () => {
    monter();
    expect(screen.getByText(/Ont joué ce mois-ci/i)).toBeInTheDocument();
    expect(screen.getByText(/Membres actifs 90 j/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /palier Palova/i })).toBeNull();
  });

  // ⚠️ Dénominateur nul ⇒ pas de tuile, jamais « 0 % ».
  it('sans reservation, aucune tuile d annulation', () => {
    monter({ ...payload, cancelRate: null });
    expect(screen.queryByText(/Annulations/i)).toBeNull();
  });

  it('affiche le taux d annulation quand il existe', () => {
    monter();
    expect(screen.getByText(/Annulations/i)).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
  });

  // ⚠️ L'argent ne s'écrit QUE dans le bloc Finances — sauf ce qu'un décrocheur rapportait,
  // qui EST le sujet de ce bloc.
  it('n ecrit pas le chiffre d affaires du club', () => {
    monter();
    expect(screen.queryByText(/chiffre d’affaires/i)).toBeNull();
    expect(screen.queryByText(/930,00 €/)).toBeNull();
  });
});
