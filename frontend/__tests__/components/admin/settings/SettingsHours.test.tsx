import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsHours } from '@/components/admin/settings/SettingsHours';
import type { ClubAdminDetail } from '@/lib/api';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }) }) }));

const clubWith = (weeklyHours: ClubAdminDetail['weeklyHours']) => ({ weeklyHours } as ClubAdminDetail);

describe('SettingsHours', () => {
  // ⚠️ Une semaine vide n'est PAS un club fermé : le serveur replie sur les heures entières
  // historiques des terrains. Sans cet avertissement, l'écran montre sept jours « fermé »
  // pendant que la grille de réservation vend des créneaux.
  it('avertit quand aucune journée n’est réglée', () => {
    render(<SettingsHours club={clubWith(null)} set={jest.fn()} />);
    expect(screen.getByText(/Aucun horaire de semaine n’est réglé pour le club/)).toBeInTheDocument();
  });

  it('propose d’ouvrir la semaine entière en un geste', () => {
    const set = jest.fn();
    render(<SettingsHours club={clubWith(null)} set={set} />);
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir tous les jours/ }));
    expect(set).toHaveBeenCalledWith('weeklyHours', {
      1: { open: '08:00', close: '22:00' }, 2: { open: '08:00', close: '22:00' },
      3: { open: '08:00', close: '22:00' }, 4: { open: '08:00', close: '22:00' },
      5: { open: '08:00', close: '22:00' }, 6: { open: '08:00', close: '22:00' },
      7: { open: '08:00', close: '22:00' },
    });
  });

  it('se tait dès qu’une seule journée est réglée', () => {
    render(<SettingsHours club={clubWith({ 1: { open: '07:00', close: '23:00' } })} set={jest.fn()} />);
    expect(screen.queryByText(/Aucun horaire de semaine/)).not.toBeInTheDocument();
  });
});
