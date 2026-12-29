import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OffersShowcase } from '@/components/clubhouse/OffersShowcase';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';
import type { PublicOffers } from '@/lib/api';

jest.mock('next/dynamic', () => () => {
  const Stub = () => <div data-testid="stripe-step" />;
  return Stub;
});
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: null, slug: 'tc' }) }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    getMyPreRegistrations: jest.fn(),
    preRegisterPlan: jest.fn(),
    preRegisterPackage: jest.fn(),
    createOfferPlanIntent: jest.fn(),
  },
}));

const plan = {
  id: 'pl1', name: 'Offre famille', description: null, imageUrl: null, billingMode: 'ONE_OFF' as const,
  periodPrice: '190.00', periodMonths: 12, commitmentMonths: 0, fixedStartAt: null, fixedEndAt: null,
  saleOpensAt: null, saleClosesAt: null, offPeakOnly: false, benefit: 'INCLUDED' as const,
  discountPercent: null, dailyCap: null, weeklyCap: null, sportKeys: ['tennis'],
};
const offers = (preRegistration: boolean, onlinePurchase = true): PublicOffers => ({
  plans: [{ ...plan, preRegistration }], packages: [], onlinePurchase,
});

const wrap = (o: PublicOffers, token: string | null = 't', onAuthPrompt = () => {}) =>
  render(
    <ThemeProvider>
      <OffersShowcase offers={o} token={token} isMember onAuthPrompt={onAuthPrompt} onPurchased={() => {}} />
    </ThemeProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  (api.getMyPreRegistrations as jest.Mock).mockResolvedValue([]);
});

describe('OffersShowcase — pré-inscription', () => {
  it('offre sur demande, même avec paiement en ligne : « Demander l’inscription », jamais « Souscrire »', async () => {
    wrap(offers(true, true));
    fireEvent.click(await screen.findByRole('button', { name: 'Sur demande' }));
    expect(screen.getByRole('button', { name: 'Envoyer ma demande' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Souscrire ·/ })).toBeNull();
    expect(screen.getByText(/Aucun paiement maintenant/)).toBeInTheDocument();
  });

  it('offre normale : inchangée', async () => {
    wrap(offers(false, true));
    fireEvent.click(screen.getByRole('button', { name: 'Souscrire' }));
    expect(screen.getByRole('button', { name: /Souscrire ·/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer ma demande' })).toBeNull();
  });

  it('envoie la demande avec le commentaire, puis le dit', async () => {
    (api.preRegisterPlan as jest.Mock).mockResolvedValue({ id: 'r1', status: 'PENDING' });
    wrap(offers(true));
    await waitFor(() => expect(api.getMyPreRegistrations).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'Sur demande' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /Un mot pour le club/ }), { target: { value: 'Pour Léa et Tom' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande' }));
    await waitFor(() => expect(api.preRegisterPlan).toHaveBeenCalledWith('tc', 'pl1', 'Pour Léa et Tom', 't'));
    expect(await screen.findByText('Demande envoyée')).toBeInTheDocument();
  });

  it('sans session : invite à se connecter, rien n’est envoyé', async () => {
    const onAuthPrompt = jest.fn();
    wrap(offers(true), null, onAuthPrompt);
    fireEvent.click(screen.getByRole('button', { name: 'Sur demande' }));
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande' }));
    expect(onAuthPrompt).toHaveBeenCalled();
    expect(api.preRegisterPlan).not.toHaveBeenCalled();
  });

  it('une demande déjà en attente : la carte et la feuille le disent, plus de bouton d’envoi', async () => {
    (api.getMyPreRegistrations as jest.Mock).mockResolvedValue([
      { id: 'r1', status: 'PENDING', plan: { id: 'pl1', name: 'Offre famille', periodPrice: '190', periodMonths: 12 }, packageTemplate: null, comment: null, decisionNote: null, createdAt: '', decidedAt: null },
    ]);
    wrap(offers(true));
    fireEvent.click(await screen.findByRole('button', { name: 'En attente du club' }));
    expect(screen.getAllByText('En attente du club').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Envoyer ma demande' })).toBeNull();
  });

  it('un refus du serveur s’affiche en français dans la feuille', async () => {
    (api.preRegisterPlan as jest.Mock).mockRejectedValue(new Error('PRE_REGISTRATION_EXISTS'));
    wrap(offers(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Sur demande' }));
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande' }));
    expect(await screen.findByText('Vous avez déjà une demande en cours pour cette offre.')).toBeInTheDocument();
  });
});
