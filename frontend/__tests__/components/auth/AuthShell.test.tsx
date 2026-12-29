import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthShell } from '../../../components/auth/AuthShell';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { PANEL_COPY } from '../../../lib/session/authShell';

const useClubMock = jest.fn();
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => useClubMock() }));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: { getClubSponsors: jest.fn().mockResolvedValue([]) },
}));
import { api } from '../../../lib/api';

// Seuls les champs lus par AuthShell/ClubTile comptent ; le reste de ClubDetail est ignoré.
const CLUB = {
  id: 'c1', slug: 'padel-arena-paris', name: 'Padel Arena Paris', city: 'Paris',
  logoUrl: null, accentColor: '#7a4dd8', clubHouseSections: null,
} as never;

const SPONSORS = [
  { id: 's1', name: 'Wilson', logoUrl: '/uploads/sponsors/1.png' },
  { id: 's2', name: 'Brasserie du coin', logoUrl: '/uploads/sponsors/2.png' },
] as never;

const wrap = (ui: ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('AuthShell', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.getClubSponsors as jest.Mock).mockResolvedValue([]);
    useClubMock.mockReturnValue({ slug: null, club: null, loading: false });
  });

  it('hôte plateforme : panneau Palova (headline + ligne joueur dans panneau ET bandeau)', () => {
    wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
    expect(screen.getByText(PANEL_COPY.player.headline)).toBeInTheDocument();
    // La ligne apparaît deux fois : panneau desktop + bandeau mobile (bascule CSS, les deux sont dans le DOM).
    expect(screen.getAllByText(PANEL_COPY.player.line)).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Bon retour.' })).toBeInTheDocument();
    expect(screen.getByText('form')).toBeInTheDocument();
  });

  // ⚠️ `async` + attente de l'appel partenaires : sur un hôte club, AuthShell pose un
  // `setPartners` au retour du fetch. Sans cette attente, la mise à jour tombe après la
  // fin du test → avertissement `act(...)` (le test passe, mais la suite devient bruyante).
  it('hôte club : identité club (nom, ville, initiale, « propulsé par ») sans headline Palova', async () => {
    useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
    wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
    await waitFor(() => expect(api.getClubSponsors).toHaveBeenCalled());
    // Nom du club dans le panneau ET le bandeau ; initiale en repli de logo.
    expect(screen.getAllByText('Padel Arena Paris').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Paris')).toBeInTheDocument(); // ville (panneau seul)
    expect(screen.getAllByText('P').length).toBeGreaterThanOrEqual(1); // initiale de la tuile logo
    expect(screen.getByText(/propulsé par/)).toBeInTheDocument();
    expect(screen.queryByText(PANEL_COPY.player.headline)).toBeNull();
  });

  it("audience 'club' prime sur l'identité club (créer un NOUVEAU club = panneau Palova B2B)", () => {
    useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
    wrap(<AuthShell audience="club" title="Créez."><div>form</div></AuthShell>);
    expect(screen.getByText(PANEL_COPY.club.headline)).toBeInTheDocument();
    expect(screen.queryByText('Padel Arena Paris')).toBeNull();
  });

  it('title omis : aucun heading (les étapes verify/reset portent le leur)', () => {
    wrap(<AuthShell><div>form</div></AuthShell>);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  describe('partenaires du club', () => {
    it('hôte club : logos rendus dans le panneau ET le bandeau', async () => {
      (api.getClubSponsors as jest.Mock).mockResolvedValue(SPONSORS);
      useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      // Panneau desktop + bandeau mobile : les deux sont dans le DOM (bascule CSS).
      await waitFor(() => expect(screen.getAllByAltText('Wilson')).toHaveLength(2));
      expect(api.getClubSponsors).toHaveBeenCalledWith('padel-arena-paris');
    });

    it('hôte plateforme : aucun appel partenaires', async () => {
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      await waitFor(() => expect(screen.getByText('form')).toBeInTheDocument());
      expect(api.getClubSponsors).not.toHaveBeenCalled();
    });

    it("audience 'club' : aucun appel partenaires même sur un hôte club", async () => {
      useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
      wrap(<AuthShell audience="club" title="Créez."><div>form</div></AuthShell>);
      await waitFor(() => expect(screen.getByText('form')).toBeInTheDocument());
      expect(api.getClubSponsors).not.toHaveBeenCalled();
    });

    it('section « Partenaires » masquée au Club-house : aucun appel', async () => {
      useClubMock.mockReturnValue({
        slug: 'padel-arena-paris', loading: false,
        club: { ...(CLUB as object), clubHouseSections: [{ key: 'sponsors', visible: false }] },
      });
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      await waitFor(() => expect(screen.getByText('form')).toBeInTheDocument());
      expect(api.getClubSponsors).not.toHaveBeenCalled();
    });

    it("l'appel échoue : l'écran d'auth rend normalement, sans bandeau d'erreur", async () => {
      (api.getClubSponsors as jest.Mock).mockRejectedValue(new Error('boom'));
      useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      await waitFor(() => expect(api.getClubSponsors).toHaveBeenCalled());
      expect(screen.getByText('form')).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Partenaires du club' })).toBeNull();
    });
  });

  describe('photo de couverture du club', () => {
    it('bande nette en mobile, voile + photo en fond du panneau', async () => {
      useClubMock.mockReturnValue({
        slug: 'padel-arena-paris', loading: false,
        club: { ...(CLUB as object), coverImageUrl: '/uploads/covers/c1.jpg' },
      });
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      await waitFor(() => expect(api.getClubSponsors).toHaveBeenCalled());
      // Panneau desktop (photo en calque + voile) ET bandeau mobile (bande nette).
      expect(screen.getByTestId('auth-cover-photo')).toHaveAttribute('src', '/uploads/covers/c1.jpg');
      expect(screen.getByTestId('auth-cover-band')).toHaveAttribute('src', '/uploads/covers/c1.jpg');
      // Décoratives : elles ne doivent pas être annoncées par un lecteur d'écran.
      expect(screen.getByTestId('auth-cover-photo')).toHaveAttribute('alt', '');
      expect(screen.getByTestId('auth-cover-band')).toHaveAttribute('alt', '');
    });

    it('club SANS photo : ni bande, ni calque (aspect d\'avant)', async () => {
      useClubMock.mockReturnValue({ slug: 'padel-arena-paris', club: CLUB, loading: false });
      wrap(<AuthShell title="Bon retour."><div>form</div></AuthShell>);
      await waitFor(() => expect(api.getClubSponsors).toHaveBeenCalled());
      expect(screen.queryByTestId('auth-cover-photo')).toBeNull();
      expect(screen.queryByTestId('auth-cover-band')).toBeNull();
    });

    it("audience 'club' : jamais la photo du club (panneau Palova B2B)", async () => {
      useClubMock.mockReturnValue({
        slug: 'padel-arena-paris', loading: false,
        club: { ...(CLUB as object), coverImageUrl: '/uploads/covers/c1.jpg' },
      });
      wrap(<AuthShell audience="club" title="Créez."><div>form</div></AuthShell>);
      await waitFor(() => expect(screen.getByText('form')).toBeInTheDocument());
      expect(screen.queryByTestId('auth-cover-photo')).toBeNull();
      expect(screen.queryByTestId('auth-cover-band')).toBeNull();
    });
  });
});
