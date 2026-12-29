import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminPackagesPage from '../../../app/admin/packages/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext } from '../../../lib/admin/adminRole';

jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1', clubSports: [{ sport: { key: 'padel', name: 'Padel' } }, { sport: { key: 'tennis', name: 'Tennis' } }] } }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetPackageTemplates: jest.fn(),
    adminGetSubscriptionPlans: jest.fn(),
    adminGetSubscriptionOverview: jest.fn(),
    adminCreatePackageTemplate: jest.fn(),
    adminUpdatePackageTemplate: jest.fn(),
    adminUploadPackageTemplateImage: jest.fn(),
    adminCreateSubscriptionPlan: jest.fn(),
    adminUpdateSubscriptionPlan: jest.fn(),
    adminUploadSubscriptionPlanImage: jest.fn(),
    // Onglet « Promotions » (ex-page /admin/promotions, absorbée le 2026-08-04)
    adminGetPromotions: jest.fn(),
    adminGetResources: jest.fn(),
    adminCreatePromotion: jest.fn(),
    adminUpdatePromotion: jest.fn(),
    adminDeletePromotion: jest.fn(),
  },
  assetUrl: (u: string | null) => u,
}));
import { api } from '../../../lib/api';

const tpl = {
  id: 'tpl-1', kind: 'ENTRIES', name: 'Carte 10 parties', sportKeys: ['padel'], description: null, imageUrl: null,
  price: '117.00', entriesCount: 10, walletAmount: null, validityDays: 180, isActive: true, createdAt: '2026-01-01T00:00:00Z',
  stats: { soldCount: 23, activeCount: 8, outstandingAmount: '0.00' },
};
const plan = {
  id: 'plan-1', name: 'Padel illimité', description: null, imageUrl: null, sportKeys: ['padel'],
  periodPrice: '49.00', periodMonths: 1, billingMode: 'RECURRING', commitmentMonths: 12, offPeakOnly: false, benefit: 'INCLUDED', discountPercent: null,
  dailyCap: null, weeklyCap: null, isActive: true, createdAt: '2026-01-01T00:00:00Z',
};
const overview = {
  kpis: { activeCount: 12, monthlyRevenueCents: 58800, expiringSoonCount: 0 },
  plans: [{ id: 'plan-1', name: 'Padel illimité', periodPrice: '49.00', periodMonths: 1, monthlyRevenueCents: 58800, benefit: 'INCLUDED', discountPercent: null, sportKeys: ['padel'], isActive: true, activeCount: 12 }],
  subscribers: Array.from({ length: 12 }, (_, i) => ({
    id: `s${i}`, user: { id: `u${i}`, firstName: 'A', lastName: 'B', avatarUrl: null }, planId: 'plan-1', planName: 'Padel illimité',
    status: 'ACTIVE', startedAt: '2026-01-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z', periodPriceSnapshot: '49.00', sportKeys: ['padel'],
  })),
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.adminGetPackageTemplates as jest.Mock).mockResolvedValue([tpl]);
  (api.adminGetSubscriptionPlans as jest.Mock).mockResolvedValue([plan]);
  (api.adminGetSubscriptionOverview as jest.Mock).mockResolvedValue(overview);
  (api.adminGetPromotions as jest.Mock).mockResolvedValue([{
    id: 'promo-1', name: 'Promo été', startDate: '2026-08-01', endDate: '2026-08-31',
    windowStart: null, windowEnd: null, kind: 'PERCENT', percentOff: 20, fixedPrice: null,
    enabled: true, resourceIds: [], createdAt: '2026-07-01T00:00:00Z',
  }]);
  (api.adminGetResources as jest.Mock).mockResolvedValue([{ id: 'court-1', name: 'Court 1' }]);
});

const mount = (role: 'OWNER' | 'ADMIN' | 'STAFF' | null = 'ADMIN') =>
  render(<AdminRoleContext.Provider value={role}><ThemeProvider><AdminPackagesPage /></ThemeProvider></AdminRoleContext.Provider>);

it('viewer STAFF : page réservée aux administrateurs, aucun fetch offres', async () => {
  mount('STAFF');
  expect(screen.getByText(/réservée aux administrateurs/i)).toBeInTheDocument();
  expect(api.adminGetPackageTemplates).not.toHaveBeenCalled();
});

it('affiche le titre « Offres & tarifs » et une section par sport', async () => {
  (api.adminGetPackageTemplates as jest.Mock).mockResolvedValue([tpl, { ...tpl, id: 'tpl-2', name: 'Carte Tennis', sportKeys: ['tennis'] }]);
  mount();
  expect(await screen.findByRole('heading', { name: 'Offres & tarifs' })).toBeInTheDocument();
  const kickers = await screen.findAllByTestId('offer-sport-kicker');
  expect(kickers.map((k) => k.textContent)).toEqual(['Padel', 'Tennis']);
});

it('l\'onglet Promotions montre les promotions, sans quitter la page', async () => {
  (api.adminGetPackageTemplates as jest.Mock).mockResolvedValue([tpl]);
  mount();
  await screen.findByRole('heading', { name: 'Offres & tarifs' });
  expect(screen.queryByText('Promo été')).toBeNull();          // onglet Offres : rien des promos
  fireEvent.click(screen.getByRole('button', { name: 'Promotions' }));
  expect(await screen.findByText('Promo été')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Offres & tarifs' })).toBeInTheDocument();   // toujours la même page
  // le bouton « Créer une offre » s'efface : il ne crée pas de promotion
  expect(screen.queryByRole('button', { name: /Créer une offre/ })).toBeNull();
});

it('ouvre directement l\'onglet Promotions depuis ?tab=promotions (redirection de l\'ancienne route)', async () => {
  window.history.replaceState(null, '', '/admin/packages?tab=promotions');
  (api.adminGetPackageTemplates as jest.Mock).mockResolvedValue([tpl]);
  mount();
  expect(await screen.findByText('Promo été')).toBeInTheDocument();
  window.history.replaceState(null, '', '/admin/packages');
});

it('rend une carte par offre avec son pouls', async () => {
  mount();
  expect(await screen.findByText('Carte 10 parties')).toBeInTheDocument();
  expect(screen.getByText('Padel illimité')).toBeInTheDocument();
  expect(screen.getByText('8 en circulation · 23 vendus')).toBeInTheDocument();
  expect(screen.getByText(/12 abonnés actifs · équiv. 588 €\/mois/)).toBeInTheDocument();
});

it('une saison à 300 € sur dix mois affiche sa durée et un équivalent de 30 €/mois', async () => {
  (api.adminGetSubscriptionPlans as jest.Mock).mockResolvedValue([{ ...plan, periodPrice: '300.00', periodMonths: 10, billingMode: 'ONE_OFF' }]);
  (api.adminGetSubscriptionOverview as jest.Mock).mockResolvedValue({
    ...overview, plans: [{ ...overview.plans[0], activeCount: 1, monthlyRevenueCents: 3000 }],
  });
  mount();
  expect(await screen.findByText('/ 10 mois')).toBeInTheDocument();
  expect(screen.getByText(/équiv. 30 €\/mois/)).toBeInTheDocument();
  expect(screen.queryByText(/Engagement 12 mois/)).not.toBeInTheDocument();
});

it('« Créer une offre » ouvre le studio', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Créer une offre/ }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  expect(screen.getByText('Ce que verront vos joueurs')).toBeInTheDocument();
});

it('le studio propose les sports DU club, nommés — jamais une liste fixe de clés brutes', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Créer une offre/ }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Padel' })).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Tennis' })).toBeInTheDocument();
  // Le club n'a pas de squash : il ne doit pas être proposé, ni sous sa clé brute.
  expect(within(dialog).queryByRole('button', { name: 'squash' })).toBeNull();
  expect(within(dialog).queryByRole('button', { name: 'padel' })).toBeNull();
});

it('crée un carnet via le studio (create + upload image sauté sans fichier)', async () => {
  (api.adminCreatePackageTemplate as jest.Mock).mockResolvedValue({ ...tpl, id: 'tpl-new' });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Créer une offre/ }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: /Carnet/ }));
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Carte 5' } });
  fireEvent.change(screen.getByLabelText('Prix de vente €'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('Entrées'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Mettre en vente' }));
  await waitFor(() => expect(api.adminCreatePackageTemplate).toHaveBeenCalledWith(
    'club-1', expect.objectContaining({ kind: 'ENTRIES', name: 'Carte 5', price: 60, entriesCount: 5 }), 'tok',
  ));
  expect(api.adminUploadPackageTemplateImage).not.toHaveBeenCalled();
});

it('« Modifier » un abonnement préremplit le studio et enregistre via update', async () => {
  (api.adminUpdateSubscriptionPlan as jest.Mock).mockResolvedValue(plan);
  mount();
  await screen.findByText('Padel illimité');
  const planCard = screen.getByText('Padel illimité').closest('div')!.parentElement!.parentElement!;
  fireEvent.click(within(planCard).getByRole('button', { name: 'Modifier' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByDisplayValue('Padel illimité')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(api.adminUpdateSubscriptionPlan).toHaveBeenCalledWith(
    'club-1', 'plan-1', expect.objectContaining({ name: 'Padel illimité', periodPrice: 49 }), 'tok',
  ));
});

it('« Retirer » désactive l’offre', async () => {
  (api.adminUpdatePackageTemplate as jest.Mock).mockResolvedValue({ ...tpl, isActive: false });
  mount();
  await screen.findByText('Carte 10 parties');
  const tplCard = screen.getByText('Carte 10 parties').closest('div')!.parentElement!.parentElement!;
  fireEvent.click(within(tplCard).getByRole('button', { name: 'Retirer' }));
  await waitFor(() => expect(api.adminUpdatePackageTemplate).toHaveBeenCalledWith(
    'club-1', 'tpl-1', { isActive: false }, 'tok',
  ));
});

it('un sport sans offre ne rend pas son intitulé', async () => {
  (api.adminGetSubscriptionPlans as jest.Mock).mockResolvedValue([]);
  (api.adminGetSubscriptionOverview as jest.Mock).mockResolvedValue({ kpis: { activeCount: 0, monthlyRevenueCents: 0, expiringSoonCount: 0 }, plans: [], subscribers: [] });
  mount();
  await screen.findByText('Carte 10 parties');
  const kickers = screen.getAllByTestId('offer-sport-kicker');
  expect(kickers.map((k) => k.textContent)).toEqual(['Padel']);
});

it('aucune offre → carte d’état vide seule, pas d’intitulés de section', async () => {
  (api.adminGetPackageTemplates as jest.Mock).mockResolvedValue([]);
  (api.adminGetSubscriptionPlans as jest.Mock).mockResolvedValue([]);
  (api.adminGetSubscriptionOverview as jest.Mock).mockResolvedValue({ kpis: { activeCount: 0, monthlyRevenueCents: 0, expiringSoonCount: 0 }, plans: [], subscribers: [] });
  mount();
  expect(await screen.findByText('Créez votre première offre')).toBeInTheDocument();
  expect(screen.queryByTestId('offer-sport-kicker')).toBeNull();
});

it('club multi-sport : bandeau de couleur de sport, badge de couleur de type, distincts', async () => {
  mount();
  await screen.findByText('Padel illimité');
  const planCard = screen.getByText('Padel illimité').closest('div')!.parentElement!.parentElement!;
  const stripe = within(planCard).getByTestId('offer-card-stripe');
  expect(stripe).toHaveStyle({ background: '#7FAE86' }); // couleur padel
  expect(within(planCard).getByText('Abonnement')).toBeInTheDocument(); // badge de type toujours présent
});

describe('pré-inscription dans le studio', () => {
  it('un carnet coché « Sur pré-inscription » part avec preRegistration: true', async () => {
    (api.adminCreatePackageTemplate as jest.Mock).mockResolvedValue({ ...tpl, id: 'tpl-new' });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Créer une offre/ }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: /Carnet/ }));
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Carte 5' } });
    fireEvent.change(screen.getByLabelText('Prix de vente €'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Entrées'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('switch', { name: /Sur pré-inscription/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mettre en vente' }));
    await waitFor(() => expect(api.adminCreatePackageTemplate).toHaveBeenCalledWith(
      'club-1', expect.objectContaining({ preRegistration: true }), 'tok',
    ));
  });

  it("indisponible sur une adhésion reconduite, et l'écran dit pourquoi", async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Créer une offre/ }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('switch', { name: 'Reconduction automatique' }));
    const sw = screen.getByRole('switch', { name: /Sur pré-inscription/ });
    expect(sw).toHaveAttribute('aria-disabled', 'true');
    expect(sw).toHaveAccessibleName(/se paie en ligne/);
  });
});
