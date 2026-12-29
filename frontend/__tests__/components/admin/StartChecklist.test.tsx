import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StartChecklist } from '@/components/admin/StartChecklist';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ONBOARDING_HIDDEN_KEY } from '@/lib/admin/onboarding';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { adminGetOnboardingStatus: jest.fn() },
}));
import { api } from '@/lib/api';

const partial = {
  hasLogo: true, sportsCount: 1, resourcesCount: 4,
  hasPresentation: false, stripeStatus: 'NONE', offersCount: 0, eventsCount: 0,
  hasLegalInfo: false,
};
const complete = {
  hasLogo: true, sportsCount: 1, resourcesCount: 4,
  hasPresentation: true, stripeStatus: 'ACTIVE', offersCount: 1, eventsCount: 1,
  hasLegalInfo: true,
};

const wrap = () => render(
  <ThemeProvider><StartChecklist clubId="c1" token="t" /></ThemeProvider>,
);

describe('StartChecklist', () => {
  beforeEach(() => { jest.clearAllMocks(); window.localStorage.clear(); });

  it('n’affiche que la suite, et renvoie au wizard tant qu’il est inachevé', async () => {
    // `partial` a son socle légal incomplet → le wizard n'est pas fini.
    (api.adminGetOnboardingStatus as jest.Mock).mockResolvedValue(partial);
    wrap();
    expect(await screen.findByText('0/5')).toBeInTheDocument();

    const stripe = screen.getByText('Le paiement en ligne (Stripe)').closest('a')!;
    expect(stripe).toHaveAttribute('href', '/admin/payments');

    // ⚠️ Le jalon conditionnel remplace l'ancien lien « Rouvrir le guide de démarrage » : deux
    // objets ne peuvent pas porter le même nom.
    expect(screen.getByText('Terminer la mise en route').closest('a')).toHaveAttribute('href', '/admin/onboarding');
    expect(screen.queryByText(/Rouvrir le guide/)).not.toBeInTheDocument();

    // Les jalons du wizard ne sont plus repris ici.
    expect(screen.queryByText('Vos terrains')).not.toBeInTheDocument();
    expect(screen.queryByText('Logo & couleur')).not.toBeInTheDocument();
  });

  it('la croix masque la carte et persiste en localStorage', async () => {
    (api.adminGetOnboardingStatus as jest.Mock).mockResolvedValue(partial);
    wrap();
    await screen.findByText('0/5');
    fireEvent.click(screen.getByLabelText('Masquer le guide de démarrage'));
    expect(screen.queryByText('0/5')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(ONBOARDING_HIDDEN_KEY('c1'))).toBe('hidden');
  });

  it('déjà masquée : ne fetch pas, ne rend rien', async () => {
    window.localStorage.setItem(ONBOARDING_HIDDEN_KEY('c1'), 'hidden');
    (api.adminGetOnboardingStatus as jest.Mock).mockResolvedValue(partial);
    const { container } = wrap();
    await waitFor(() => expect(container.firstChild).toBeNull());
    expect(api.adminGetOnboardingStatus).not.toHaveBeenCalled();
  });

  // ⚠️ Le fait qui compte : avec 4 jalons atteignables, la carte s'efface d'elle-même. La liste
  // à 9 ne tombait jamais à 9/9 pour un club sans Stripe, sans carnets et sans tournoi.
  it('club complet : ne rend rien', async () => {
    (api.adminGetOnboardingStatus as jest.Mock).mockResolvedValue(complete);
    const { container } = wrap();
    await waitFor(() => expect(api.adminGetOnboardingStatus).toHaveBeenCalled());
    await waitFor(() => expect(container.firstChild).toBeNull());
  });

  it('erreur API : ne rend rien (jamais de carte cassée)', async () => {
    (api.adminGetOnboardingStatus as jest.Mock).mockRejectedValue(new Error('boom'));
    const { container } = wrap();
    await waitFor(() => expect(api.adminGetOnboardingStatus).toHaveBeenCalled());
    await waitFor(() => expect(container.firstChild).toBeNull());
  });
});
