import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ProfileConfidentialite } from '@/components/profile/tabs/ProfileConfidentialite';
import type { MyProfile } from '@/lib/api';

const profile = { statsVisibility: 'NOBODY', showInLeaderboard: false } as MyProfile;

function renderTab(set: (k: string, v: unknown) => void, over: Partial<MyProfile> = {}) {
  return render(
    <ThemeProvider>
      <ProfileConfidentialite profile={{ ...profile, ...over } as MyProfile} set={set as any} />
    </ThemeProvider>,
  );
}

describe('ProfileConfidentialite', () => {
  it('affiche les 4 crans, « Personne » coché par défaut', () => {
    renderTab(jest.fn());
    expect(screen.getByText('Personne')).toBeInTheDocument();
    expect(screen.getByText('Mes amis confirmés')).toBeInTheDocument();
    expect(screen.getByText('Les membres de mes clubs')).toBeInTheDocument();
    expect(screen.getByText('Tout joueur Palova connecté')).toBeInTheDocument();
    expect(screen.getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true'))
      .toHaveTextContent(/Personne/);
  });

  it('appelle set(\'statsVisibility\', ...) au clic sur un autre cran', () => {
    const set = jest.fn();
    renderTab(set);
    fireEvent.click(screen.getByText('Les membres de mes clubs'));
    expect(set).toHaveBeenCalledWith('statsVisibility', 'CLUB_MEMBERS');
  });

  it('rappelle que le niveau reste toujours visible', () => {
    renderTab(jest.fn());
    expect(screen.getByText(/niveau reste visible/)).toBeInTheDocument();
  });

  /**
   * Le classement du club est le SEUL endroit où un joueur réglé sur « Personne » apparaît
   * quand même, nom et niveau compris — et son interrupteur vivait dans un AUTRE onglet
   * (Préférences). Les deux répondent à la même question, ils se règlent au même endroit.
   */
  it('porte l interrupteur du classement, à côté du réglage des stats', () => {
    const set = jest.fn();
    renderTab(set);
    const bascule = screen.getByRole('switch', { name: /classements/i });
    expect(bascule).toBeInTheDocument();
    fireEvent.click(bascule);
    expect(set).toHaveBeenCalledWith('showInLeaderboard', true);
  });

  /**
   * La mention disait « visible dans les parties ouvertes » et s'arrêtait là. Le niveau part
   * AUSSI sur la carte d'aperçu d'une partie partagée (card.png), servie sans aucune
   * authentification — c'est la seule fuite hors de Palova, et c'était la seule tue.
   */
  it('nomme l aperçu partagé hors de Palova, pas seulement les parties ouvertes', () => {
    renderTab(jest.fn());
    expect(screen.getByText(/aperçu|partagé/i)).toBeInTheDocument();
  });
});
