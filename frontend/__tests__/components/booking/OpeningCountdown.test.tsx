import { render, screen } from '@testing-library/react';
import { OpeningPanel, OpeningBanner } from '@/components/booking/OpeningCountdown';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: new Proxy({}, { get: (_t, p) => (typeof p === 'string' && p === 'mode' ? 'light' : '#000') }) }),
}));

describe('OpeningCountdown', () => {
  const opensAt = new Date('2026-07-18T22:00:00.000Z').getTime();

  it('OpeningPanel affiche le jour, l\'heure d\'ouverture, le compte à rebours et la promesse d\'apparition auto', () => {
    render(<OpeningPanel dayLabel="samedi 19 juillet" opensAtMs={opensAt} nowMs={opensAt - (3 * 3600_000 + 12 * 60_000 + 45_000)} tz="Europe/Paris" />);
    expect(screen.getByText(/samedi 19 juillet/i)).toBeInTheDocument();
    expect(screen.getByText(/Ouvre à 00h00/)).toBeInTheDocument();
    // Compteur SEGMENTÉ : chaque nombre porte son unité (« 03:12:45 » ne disait pas de quoi).
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('h')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('min')).toBeInTheDocument();
    expect(screen.getByText('45')).toBeInTheDocument();
    expect(screen.getByText('s')).toBeInTheDocument();
    expect(screen.getByText(/apparaîtront tout seuls/i)).toBeInTheDocument();
  });

  it('OpeningPanel porte les faits que le joueur n\'avait nulle part : ce qui ouvre, la règle du club, l\'avance des abonnés', () => {
    render(<OpeningPanel dayLabel="samedi 19 juillet" opensAtMs={opensAt} nowMs={opensAt - 3_600_000} tz="Europe/Paris"
      rule="Ce club ouvre ses créneaux 7 jours à l’avance, chaque jour à minuit."
      whatOpens="3 terrains de padel à réserver ce jour-là."
      memberDays={14} />);
    expect(screen.getByText(/3 terrains de padel/)).toBeInTheDocument();
    expect(screen.getByText(/7 jours à l’avance/)).toBeInTheDocument();
    expect(screen.getByText(/abonnés réservent 14 jours/i)).toBeInTheDocument();
  });

  it('OpeningPanel offre une sortie : le panneau remplace la grille, l\'ouverture peut être à 23 h', () => {
    const back = jest.fn();
    render(<OpeningPanel dayLabel="samedi 19 juillet" opensAtMs={opensAt} nowMs={opensAt - 23 * 3600_000} tz="Europe/Paris"
      back={{ dayLabel: 'vendredi 18 juillet', onClick: back }} />);
    screen.getByRole('button', { name: /Revenir au vendredi 18 juillet/i }).click();
    expect(back).toHaveBeenCalled();
  });

  it('OpeningBanner (compte à rebours court) affiche l\'heure d\'ouverture et le reste étiqueté', () => {
    render(<OpeningBanner dayLabel="samedi 19 juillet" opensAtMs={opensAt} nowMs={opensAt - 125_000} tz="Europe/Paris" />);
    expect(screen.getByText('00h00')).toBeInTheDocument();
    expect(screen.getByText('2 min 05 s')).toBeInTheDocument();
  });

  it('OpeningBanner variante « ouvert » : bouton qui remonte onGoToDay', () => {
    const go = jest.fn();
    render(<OpeningBanner dayLabel="samedi 19 juillet" opensAtMs={opensAt} nowMs={opensAt + 1000} tz="Europe/Paris" onGoToDay={go} />);
    screen.getByRole('button', { name: /sont ouverts/i }).click();
    expect(go).toHaveBeenCalled();
  });
});
