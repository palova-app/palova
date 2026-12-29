import { render, screen, fireEvent } from '@testing-library/react';
import { GapsPanel } from '../../../../components/admin/dashboard/GapsPanel';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { OccupancyPayload } from '../../../../lib/admin/insights';

const payload: OccupancyPayload = {
  fromHour: 8, toHour: 22, timezone: 'Europe/Paris',
  past: {
    fromIso: '2026-07-19', toIso: '2026-09-12',
    cells: [{ weekday: 2, hour: 14, openMin: 480, soldMin: 48 }],
  },
  future: {
    fromIso: '2026-09-13', toIso: '2026-09-26',
    cells: [{ weekday: 4, hour: 19, openMin: 60, soldMin: 0 }],
  },
  gaps: [{ weekday: 2, fromHour: 14, toHour: 16, rate: 0.11, unsoldCentsPerWeek: 34000 }],
};

const monter = (data: OccupancyPayload = payload) =>
  render(<ThemeProvider><GapsPanel data={data} now={new Date('2026-09-13T12:00:00Z')} /></ThemeProvider>);

describe('GapsPanel', () => {
  it('nomme le creux, son taux et ce qu il coute par semaine', () => {
    monter();
    expect(screen.getByText(/mardi 14h–16h/)).toBeInTheDocument();
    expect(screen.getByText(/11 %/)).toBeInTheDocument();
    expect(screen.getByText(/340/)).toBeInTheDocument();
  });

  // ⚠️ Le montant est au tarif NOMINAL : le dire, comme l'affiche de partie refuse d'annoncer
  // un prix pour cette raison.
  it('annonce que le montant est au tarif affiche', () => {
    monter();
    expect(screen.getByText(/au tarif affiché/i)).toBeInTheDocument();
  });

  // ⚠️ Le tableau de bord montre ET EMMÈNE : sans lien, le gérant voit son trou et n'a nulle
  // part où aller. C'est tout le passage du diagnostic au geste.
  it('chaque creux emmene au planning, au bon jour et a la bonne heure', () => {
    monter();
    const lien = screen.getByRole('link', { name: /mardi 14h–16h/ });
    // Depuis le dimanche 13, le prochain mardi est le 15.
    expect(lien).toHaveAttribute('href', '/admin/planning?date=2026-09-15&hour=14');
  });

  /**
   * ⚠️ Deux échelles de lecture, deux positions de segment : un remplissage acquis à J+3 et
   * un taux moyen sur huit semaines ne sont pas la même grandeur, et une seule carte pour les
   * deux se lirait comme une chute.
   */
  it('le segment offre le passe et le futur', () => {
    monter();
    expect(screen.getByRole('button', { name: /8 semaines/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /14 jours/i })).toBeInTheDocument();
  });

  // ⚠️ Les creux se lisent sur le PASSÉ : le futur dit ce qui reste à vendre, pas ce qui ne
  // se vend jamais. Les afficher sous la vue « à venir » mélangerait les deux lectures.
  it('les creux disparaissent en vue « a venir »', () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: /14 jours/i }));
    expect(screen.queryByText(/mardi 14h–16h/)).not.toBeInTheDocument();
    expect(screen.getByText(/remplissage déjà acquis/i)).toBeInTheDocument();
  });

  // ⚠️ Un club sans creux n'affiche pas une liste vide : il le DIT.
  it('sans creux, le panneau explique au lieu de se taire', () => {
    monter({ ...payload, gaps: [] });
    expect(screen.getByText(/Aucun creux/i)).toBeInTheDocument();
  });
});
