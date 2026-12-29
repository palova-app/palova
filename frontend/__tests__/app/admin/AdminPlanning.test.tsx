import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import AdminPlanningPage from '../../../app/admin/planning/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext, ClubStaffRole } from '../../../lib/admin/adminRole';
import { api } from '../../../lib/api';

jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1', slug: 'c' } }) }));
// Le planning lit useAdminChrome depuis le layout admin — mocké pour ne pas charger
// tout le chrome (sidebar, gardes de droits) dans un test de page isolé.
jest.mock('../../../app/admin/layout', () => ({ useAdminChrome: () => ({ collapsed: false, setCollapsed: jest.fn() }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetClub: jest.fn().mockResolvedValue({ name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null, quickPaymentMethods: ['CARD', 'VOUCHER', 'CASH'], payAtClubOnly: false }),
    adminGetResources: jest.fn(),
    adminGetMembers: jest.fn().mockResolvedValue([]),
    adminGetReservations: jest.fn(),
    adminGetActivePackages: jest.fn().mockResolvedValue([]),
    adminAutoApplySubscriptions: jest.fn().mockResolvedValue({ applied: 0 }),
    adminGetMemberSubscriptions: jest.fn().mockResolvedValue([]),
    adminListCoaches: jest.fn().mockResolvedValue([]),
    adminAddPayment: jest.fn().mockResolvedValue({ id: 'p1' }),
    refundPayment: jest.fn().mockResolvedValue({ id: 'rf1' }),
    adminAssignReservationMember: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminAddReservationParticipant: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminRemoveReservationParticipant: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminChangeReservationParticipant: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminCreateMember: jest.fn().mockResolvedValue({ tempPassword: null, existed: false }),
    adminCreateReservation: jest.fn().mockResolvedValue({ created: [{ id: 'new-1' }], skipped: [] }),
    adminCreateSeries: jest.fn().mockResolvedValue({ seriesId: 'series-1', created: 3, skipped: [] }),
    adminCancelSeries: jest.fn().mockResolvedValue({ cancelled: 0 }),
    adminGetSeries: jest.fn().mockResolvedValue({ excludedDates: [] }),
    adminExcludeSeriesPeriod: jest.fn().mockResolvedValue({ cancelled: 0 }),
    adminRescheduleReservation: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminListLessonStudents: jest.fn().mockResolvedValue([]),
    adminSetLessonCoach: jest.fn(),
    adminSetReservationType: jest.fn().mockResolvedValue({}),
  },
  assetUrl: (u: string | null) => u,
}));

const renderPage = () => render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
Element.prototype.scrollIntoView = jest.fn();

// Terrain single (capacité 2, 26 € → part 13 €) avec 2 joueurs nommés.
const singleCourt = () => ({ id: 'court-1', name: 'C1', attributes: { format: 'single' }, isActive: true, price: '26.00', offPeakPrice: null, openHour: 8, closeHour: 22, slotStepMin: null, clubSport: { id: 'cs', slotStepMin: null, durationsMin: [60], sport: { key: 'padel', name: 'Padel', resourceNoun: 'Terrain', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false } } });
const twoPlayerResa = (over: Record<string, unknown> = {}) => ({
  id: 'rv-1', resourceId: 'court-1', startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z',
  status: 'CONFIRMED', type: 'COURT', title: null, totalPrice: '26.00', paidAmount: '0.00', dueAmount: '26.00',
  resource: { id: 'court-1', name: 'C1' }, user: { id: 'u1', firstName: 'Jean', lastName: 'Test', email: 'j@x.fr' },
  payments: [], participants: [
    { id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '0.00', outstanding: '13.00' },
    { id: 'pt-2', userId: 'u2', isOrganizer: false, firstName: 'Léa', lastName: 'Roy', share: '13.00', paid: '0.00', outstanding: '13.00' },
  ], ...over,
});
const paidParticipants = () => [
  { id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '13.00', outstanding: '0.00' },
  { id: 'pt-2', userId: 'u2', isOrganizer: false, firstName: 'Léa', lastName: 'Roy', share: '13.00', paid: '13.00', outstanding: '0.00' },
];
// Terrain double (capacité 4, 52 € → part 13 €) avec le seul organisateur nommé → 3 places vides.
const doubleCourt = () => ({ ...singleCourt(), attributes: {}, price: '52.00' });
const oneNamedResa = () => twoPlayerResa({
  totalPrice: '52.00', dueAmount: '52.00',
  participants: [{ id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '0.00', outstanding: '13.00' }],
});
const resp = (reservations: unknown[]) => ({ reservations, summary: { total: '0', paid: '0', paidTotal: '0', outstanding: '0' } });

// Ouvre la modale de détail en cliquant le pavé de la réservation dans la grille.
const openModal = async () => {
  fireEvent.click((await screen.findByText('Jean Test')).closest('button') as HTMLElement);
};

beforeEach(() => { jest.clearAllMocks(); localStorage.clear(); });

// ⚠️ Le planning doit lire la semaine RÉSOLUE (repli compris), comme le serveur et comme
// `/admin/courts` : une base migrée mais pas encore remplie — et TOUT club neuf, aucun des deux
// chemins de création ne posant `weeklyHours` — a une semaine vide. Sans le repli sur les heures
// entières du terrain, l'admin voit ses sept jours barrés « fermé » pendant que la grille joueur
// vend les créneaux, et rien à l'écran ne l'explique.
describe('horaires : semaine vide → repli sur les heures entières du terrain', () => {
  const wideCourt = () => ({ ...singleCourt(), openHour: 7, closeHour: 23, weeklyHours: null });
  // ⚠️ `clearAllMocks` efface les appels, pas les implémentations : sans ce rétablissement, le
  // club posé ici resterait celui de TOUS les tests suivants (moyens de paiement compris).
  afterEach(() => {
    (api.adminGetClub as jest.Mock).mockResolvedValue({ name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null, quickPaymentMethods: ['CARD', 'VOUCHER', 'CASH'], payAtClubOnly: false });
  });

  it('borne la grille sur openHour/closeHour quand club ET terrain n’ont aucune semaine', async () => {
    (api.adminGetClub as jest.Mock).mockResolvedValue({ name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: null, quickPaymentMethods: ['CASH'], payAtClubOnly: false });
    (api.adminGetResources as jest.Mock).mockResolvedValue([wideCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
    renderPage();
    // 07:00 et 22:00 n'existent que si le repli a joué (sinon la grille retombe sur 8h-22h).
    expect(await screen.findByText('07:00')).toBeInTheDocument();
    expect(screen.getByText('22:00')).toBeInTheDocument();
  });

  it('une semaine RÉGLÉE reste souveraine (le repli ne rebouche pas un jour fermé exprès)', async () => {
    // Lundi 22 juin 2099 : seul le mardi (2) est ouvert → ce lundi-là est fermé, malgré 7h-23h.
    (api.adminGetClub as jest.Mock).mockResolvedValue({ name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null, weeklyHours: { 2: { open: '09:00', close: '18:00' } }, quickPaymentMethods: ['CASH'], payAtClubOnly: false });
    (api.adminGetResources as jest.Mock).mockResolvedValue([wideCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
    renderPage();
    await screen.findByText('C1');
    await waitFor(() => expect(screen.queryByText('07:00')).not.toBeInTheDocument());
  });
});

it('couverture auto abonnement : balaie le jour affiché avant de charger les réservations', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await screen.findByText('Jean Test');
  const dateArg = (api.adminGetReservations as jest.Mock).mock.calls[0][1].date;
  expect(api.adminAutoApplySubscriptions).toHaveBeenCalledWith('club-1', dateArg, 'tok');
});

it('couverture auto abonnement : un échec ne bloque pas le chargement de la grille', async () => {
  (api.adminAutoApplySubscriptions as jest.Mock).mockRejectedValue(new Error('boom'));
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  expect(await screen.findByText('Jean Test')).toBeInTheDocument();
});

it("encaisse la part du joueur présélectionné (tuile) avec un moyen, sans fermer la modale", async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  // Caisse : Jean (pt-1) est la 1re tuile, présélectionnée ; on encaisse en CB.
  fireEvent.click(await screen.findByRole('button', { name: 'CB' }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith(
    'club-1', 'rv-1', expect.objectContaining({ participantId: 'pt-1', method: 'CARD', amount: 13 }), 'tok',
  ));
  expect(screen.getByRole('button', { name: 'Fermer' })).toBeInTheDocument();   // modale toujours ouverte
});

it('les joueurs sont des tuiles cliquables (pas un bouton « Régler ») et les moyens un seul jeu', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  await screen.findByRole('button', { name: 'CB' });
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);                 // une tuile sélectionnable par joueur
  expect(screen.queryByRole('button', { name: 'Régler' })).toBeNull();     // plus de bouton « Régler »
  expect(screen.getAllByRole('button', { name: 'CB' })).toHaveLength(1);   // un seul jeu de moyens
});

it('propose la liste des moyens du club, et rien d\'autre', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  await screen.findByRole('button', { name: 'CB' });
  // club configuré ['CARD','VOUCHER','CASH'] → ces trois-là dans la caisse, et rien d'autre
  ['Espèces', 'Ticket CE'].forEach((l) =>
    expect(screen.getByRole('button', { name: l })).toBeInTheDocument());
  ['Virement', 'Chèque'].forEach((l) =>
    expect(screen.queryByRole('button', { name: l })).toBeNull());
  expect(screen.queryByRole('button', { name: /Autres moyens/ })).toBeNull();
});

it('un moyen NOMMÉ par le club est un bouton de la caisse du planning', async () => {
  (api.adminGetClub as jest.Mock).mockResolvedValue({
    name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null,
    quickPaymentMethods: ['CARD'], customPaymentMethods: ['Carte cadeau'], payAtClubOnly: false,
  });
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  expect(await screen.findByRole('button', { name: 'Carte cadeau' })).toBeInTheDocument();
});

it('encaisse toutes les parts (« Tout le reste ») → la caisse passe à « Soldé »', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  let n = 0;
  (api.adminGetReservations as jest.Mock).mockImplementation(() => {
    n += 1;
    return Promise.resolve(resp([n === 1 ? twoPlayerResa() : twoPlayerResa({ paidAmount: '26.00', participants: paidParticipants() })]));
  });
  renderPage();
  await openModal();
  fireEvent.click(await screen.findByRole('button', { name: /Tout le reste/ }));   // sélectionne les 2 parts
  fireEvent.click(screen.getByRole('button', { name: 'CB' }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalled());
  expect(await screen.findByText(/Soldé/)).toBeInTheDocument();
});

it("permet de sélectionner une place SANS joueur et d'encaisser sa part (anonyme)", async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([doubleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([oneNamedResa()]));
  renderPage();
  await openModal();
  await screen.findByRole('button', { name: 'CB' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Joueur 2' }));   // ajoute la 1re place vide à la sélection
  fireEvent.click(screen.getByRole('button', { name: 'CB' }));
  await waitFor(() => {
    const call = (api.adminAddPayment as jest.Mock).mock.calls.at(-1)!;
    expect(call[2]).toMatchObject({ amount: 13, method: 'CARD' });   // une part (52/4), anonyme
    expect(call[2].participantId).toBeUndefined();
  });
});

describe('Cours encadré — le coach est visible (pavé + modale)', () => {
  const lessonResa = (over: Record<string, unknown> = {}) => ({
    id: 'rv-2', resourceId: 'court-1', startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z',
    status: 'CONFIRMED', type: 'COACHING', title: null, totalPrice: '0.00', paidAmount: '0.00', dueAmount: '0.00',
    resource: { id: 'court-1', name: 'C1' }, user: null,
    payments: [], participants: [],
    lesson: { id: 'lesson-1', capacity: 4, lessonKind: 'COLLECTIVE', coach: { name: 'Lucas Moreau', photoUrl: null } },
    ...over,
  });

  it('le pavé du planning affiche « Cours · <coach> » au lieu de « Événement »', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([lessonResa()]));
    renderPage();
    // « Événement » reste le libellé du chip TYPE (sélecteur) — seule l'étiquette du pavé/sous-titre change.
    expect(await screen.findByText('Cours · Lucas Moreau')).toBeInTheDocument();
  });

  it('la modale affiche le coach (avatar + nom) au-dessus des Élèves', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([lessonResa()]));
    renderPage();
    fireEvent.click((await screen.findByText('Cours · Lucas Moreau')).closest('button') as HTMLElement);
    expect(await screen.findByText('Coach')).toBeInTheDocument();
    expect(screen.getAllByText('Lucas Moreau').length).toBeGreaterThan(0);
    expect(await screen.findByText('Élèves 0 / 4')).toBeInTheDocument();
  });

  it('« Changer » ouvre le sélecteur de coach ; la sélection change le coach et referme le sélecteur', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([lessonResa()]));
    (api.adminListCoaches as jest.Mock).mockResolvedValue([
      { id: 'coach-1', clubId: 'club-1', name: 'Lucas Moreau', photoUrl: null, isActive: true, sortOrder: 0 },
      { id: 'coach-2', clubId: 'club-1', name: 'Nina Petit', photoUrl: null, isActive: true, sortOrder: 1 },
    ]);
    (api.adminSetLessonCoach as jest.Mock).mockResolvedValue({ id: 'lesson-1', coach: { id: 'coach-2', name: 'Nina Petit', photoUrl: null } });
    renderPage();
    fireEvent.click((await screen.findByText('Cours · Lucas Moreau')).closest('button') as HTMLElement);
    await screen.findByText('Élèves 0 / 4');

    fireEvent.click(screen.getByRole('button', { name: 'Changer' }));
    const input = await screen.findByPlaceholderText('Rechercher un coach…');
    fireEvent.focus(input);
    fireEvent.click(await screen.findByText('Nina Petit'));

    await waitFor(() => expect(api.adminSetLessonCoach).toHaveBeenCalledWith('club-1', 'lesson-1', 'coach-2', 'tok'));
    expect(await screen.findByText('Nina Petit')).toBeInTheDocument();          // le nouveau coach s'affiche
    expect(screen.queryByPlaceholderText('Rechercher un coach…')).toBeNull();   // repli sur la vue statique
    expect(screen.getByRole('button', { name: 'Changer' })).toBeInTheDocument(); // à nouveau prêt à changer
  });

  it('cours sans montant dû : élèves AVANT un bouton « Encaisser un montant… » discret (plus de grande caisse)', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([lessonResa()]));
    renderPage();
    fireEvent.click((await screen.findByText('Cours · Lucas Moreau')).closest('button') as HTMLElement);
    const eleves = await screen.findByText('Élèves 0 / 4');
    const encaisser = screen.getByRole('button', { name: /Encaisser un montant/ });
    // la section élèves précède le bouton d'encaissement dans le DOM (plus sous le pli)
    expect(eleves.compareDocumentPosition(encaisser) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // plus de caisse complète : ni en-tête redondant « — C1 », ni rangée de moyens
    expect(screen.queryByText(/— C1/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'CB' })).toBeNull();
    // l'annulation reste accessible depuis la rangée discrète
    expect(screen.getByRole('button', { name: 'Annuler la réservation' })).toBeInTheDocument();
    // le bouton discret ouvre la modale « Détails · options » (montant libre)
    fireEvent.click(encaisser);
    expect(await screen.findByText('Détails · options')).toBeInTheDocument();
  });

  // ⚠️ Le picker vit désormais en FEUILLE (2026-09-01, comme le reste du site) : la « modale
  // détail réservation » de cette page n'écoute pas Échap, empiler une feuille par-dessus est
  // sans risque. La feuille étant un calque indépendant du flux, elle n'a plus besoin d'être
  // « amenée en vue » — c'est même ce qui rend le vieux contournement `scrollIntoView` inutile.
  it("« + Ajouter un élève… » ouvre l'annuaire en feuille", async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([lessonResa()]));
    (api.adminGetMembers as jest.Mock).mockResolvedValue([
      { id: 'mb-1', userId: 'u9', firstName: 'Mia', lastName: 'Membre', email: 'mia@x.fr', avatarUrl: null },
    ]);
    renderPage();
    fireEvent.click((await screen.findByText('Cours · Lucas Moreau')).closest('button') as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: '+ Ajouter un élève…' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(2);   // l'annuaire, par-dessus la fiche du créneau
    expect(await screen.findByText('Mia Membre')).toBeInTheDocument();   // l'annuaire est rendu
  });
});

describe('pastilles-initiales de paiement + panneau au survol', () => {
  it('les vignettes affichent des pastilles-initiales (qui a payé) au lieu de points anonymes', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    await screen.findByText('Jean Test');
    expect(screen.getByText('JT')).toBeInTheDocument();
    expect(screen.getByText('LR')).toBeInTheDocument();
  });

  it("le title natif est retiré quand le panneau au survol est disponible (évite le doublon d'infobulle)", async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    expect(block.title).toBe('');
  });

  it('un survol prolongé (~400ms) ouvre un panneau détaillant qui a payé et le reste dû', async () => {
    jest.useFakeTimers();
    // Double (52 €, 4 places) : pt-1 (Jean Test) réglé, pt-2 (Léa Roy) doit encore, 2 places
    // vides — le "reste" du total (39 €) diffère de celui de Léa Roy (13 €) : pas d'ambiguïté
    // de texte entre la ligne joueur et la ligne de total.
    (api.adminGetResources as jest.Mock).mockResolvedValue([doubleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
      totalPrice: '52.00', dueAmount: '52.00', paidAmount: '13.00',
      participants: [
        { id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '13.00', outstanding: '0.00' },
        { id: 'pt-2', userId: 'u2', isOrganizer: false, firstName: 'Léa', lastName: 'Roy', share: '13.00', paid: '0.00', outstanding: '13.00' },
      ],
    })]));
    renderPage();
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    fireEvent.mouseEnter(block);
    expect(screen.queryByText(/Léa Roy/)).toBeNull();          // pas immédiat
    act(() => { jest.advanceTimersByTime(400); });
    expect(screen.getByText(/Léa Roy/)).toBeInTheDocument();
    expect(screen.getByText(/reste 13/)).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('le panneau ne s’ouvre pas si la souris quitte le bloc avant le délai', async () => {
    jest.useFakeTimers();
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    fireEvent.mouseEnter(block);
    fireEvent.mouseLeave(block);
    act(() => { jest.advanceTimersByTime(400); });
    expect(screen.queryByText(/Léa Roy/)).toBeNull();
    jest.useRealTimers();
  });

  it('un mousedown (début de drag) annule un survol en cours', async () => {
    jest.useFakeTimers();
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    fireEvent.mouseEnter(block);
    fireEvent.mouseDown(block, { clientY: 300 });
    act(() => { jest.advanceTimersByTime(400); });
    expect(screen.queryByText(/Léa Roy/)).toBeNull();
    fireEvent.mouseUp(window);
    jest.useRealTimers();
  });
});

it('option club « paiement au club » : un seul bouton « Encaissé » (moyen CLUB), pas de choix de moyen', async () => {
  (api.adminGetClub as jest.Mock).mockResolvedValue({ name: 'Club', address: 'X', timezone: 'Europe/Paris', offPeakHours: null, quickPaymentMethods: ['CARD', 'VOUCHER', 'CASH'], payAtClubOnly: true });
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  const encaisse = await screen.findByRole('button', { name: /Encaissé/ });
  expect(screen.queryByRole('button', { name: 'CB' })).toBeNull();       // pas de choix de moyen
  fireEvent.click(encaisse);
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith(
    'club-1', 'rv-1', expect.objectContaining({ method: 'CLUB', amount: 13 }), 'tok',
  ));
});

it("permet d'annuler un encaissement depuis la liste (même anonyme), comme la page Encaissement", async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
    paidAmount: '13.00',   // un paiement anonyme (préréglé/Autre/entier) → n'apparaît sur aucune ligne joueur
    payments: [{ id: 'pay-1', amount: '13.00', method: 'OTHER', participantId: null, note: 'Coffre', refundedAmount: '0.00', payerName: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2026-06-22T16:05:00.000Z' }],
  })]));
  renderPage();
  await openModal();
  fireEvent.click(await screen.findByRole('button', { name: 'annuler' }));
  await waitFor(() => expect(api.refundPayment).toHaveBeenCalledWith(
    'club-1', 'pay-1', expect.objectContaining({ amount: 13 }), 'tok',
  ));
});

it("affiche la note d'un paiement « Autre » dans les encaissements (comment ça a été réglé)", async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
    paidAmount: '13.00',
    participants: [
      { id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '0.00', outstanding: '13.00' },
      { id: 'pt-2', userId: 'u2', isOrganizer: false, firstName: 'Léa', lastName: 'Roy', share: '13.00', paid: '0.00', outstanding: '13.00' },
    ],
    payments: [{ id: 'pay-1', amount: '13.00', method: 'OTHER', participantId: null, note: 'Coffre-fort', refundedAmount: '0.00', payerName: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2026-06-22T16:05:00.000Z' }],
  })]));
  renderPage();
  await openModal();
  expect(await screen.findByText(/Coffre-fort/)).toBeInTheDocument();
});

it('Échap ferme la fiche du créneau', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
  renderPage();
  await openModal();
  expect(screen.getByRole('dialog', { name: /^Créneau/ })).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: /^Créneau/ })).not.toBeInTheDocument();
});

it('la modale liste les encaissements existants (section « Encaissements »)', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
    paidAmount: '13.00',
    participants: [
      { id: 'pt-1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Test', share: '13.00', paid: '13.00', outstanding: '0.00' },
      { id: 'pt-2', userId: 'u2', isOrganizer: false, firstName: 'Léa', lastName: 'Roy', share: '13.00', paid: '0.00', outstanding: '13.00' },
    ],
    payments: [{ id: 'pay-1', amount: '13.00', method: 'CARD', participantId: 'pt-1', refundedAmount: '0.00', payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2026-06-22T16:05:00.000Z' }],
  })]));
  renderPage();
  await openModal();
  expect(await screen.findByText('Encaissements')).toBeInTheDocument();
});

it('bouton « Ajouter » → modale Studio préremplie → adminCreateReservation avec le bon body', async () => {
  (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
  (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
  fireEvent.click(await screen.findByRole('button', { name: /Créer l'événement/ }));
  await waitFor(() => expect(api.adminCreateReservation).toHaveBeenCalledWith(
    'club-1', expect.objectContaining({ resourceIds: ['court-1'], type: 'COURT' }), 'tok',
  ));
});

describe('création d’un créneau — le guichet (lot 1)', () => {
  const openCreate = async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    await screen.findByTestId('create-sentence');
  };

  it('envoie le prix décidé, la note et notify', async () => {
    await openCreate();
    fireEvent.change(screen.getByLabelText('Note interne'), { target: { value: 'clé au comptoir' } });
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement/ }));
    await waitFor(() => expect(api.adminCreateReservation).toHaveBeenCalledWith(
      'club-1',
      expect.objectContaining({ notes: 'clé au comptoir', notify: false, players: [], price: 26 }),
      'tok',
    ));
  });

  it('« Offert » envoie le motif et AUCUN prix (les deux ensemble sont refusés côté serveur)', async () => {
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'Offert' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement/ }));
    await waitFor(() => {
      const body = (api.adminCreateReservation as jest.Mock).mock.calls.at(-1)![1];
      expect(body.free).toEqual({ reason: 'Geste commercial' });
      expect(body.price).toBeUndefined();
    });
  });

  // ⚠️ 2ᵉ appel, jamais un 2ᵉ chemin d'écriture de paiement : `addPayment` porte les plafonds,
  // et un échec de caisse ne doit pas défaire une réservation déjà créée.
  it('un encaissement choisi suit la création, en second appel', async () => {
    // ⚠️ Le serveur rend un COMPTE RENDU (`created` / `skipped`), le même quel que soit le
    // nombre de terrains — plus la réservation nue.
    (api.adminCreateReservation as jest.Mock).mockResolvedValue({
      created: [{
        id: 'rv-new', type: 'COURT', totalPrice: '26.00', dueAmount: '26.00', priceSet: true,
        startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z',
        resource: { id: 'court-1', name: 'C1' }, payments: [], participants: [],
      }],
      skipped: [],
    });
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'Espèces' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement/ }));
    await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith(
      'club-1', 'rv-new', expect.objectContaining({ method: 'CASH', amount: 26 }), 'tok',
    ));
  });

  it('sans moyen choisi, rien n’est encaissé', async () => {
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement/ }));
    await waitFor(() => expect(api.adminCreateReservation).toHaveBeenCalled());
    expect(api.adminAddPayment).not.toHaveBeenCalled();
  });

  it('« Créer et enchaîner » garde la modale ouverte sur le créneau suivant', async () => {
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: /enchaîner/ }));
    await waitFor(() => expect(api.adminCreateReservation).toHaveBeenCalled());
    // Terrain à 60 min : le créneau de 08:00 laisse la place à celui de 09:00.
    expect(await screen.findByDisplayValue('09:00')).toBeInTheDocument();
  });
});

// HOUR_H = 68px : 17px = 15 min pile, 68px = 60 min pile. jsdom renvoie des rects à zéro par
// défaut (top:0), donc clientY se lit directement comme un décalage en px depuis le haut de
// la grille — pas besoin de mocker getBoundingClientRect.
describe('drag & drop de la grille', () => {
  // Le jour du CLUB (Europe/Paris, cf. useClubDay), pas le jour UTC : entre minuit et 1 h
  // (2 h l'été) à Paris, les deux diffèrent et le test échouait selon l'heure du run.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

  beforeEach(() => {
    // jsdom n'implémente pas elementFromPoint par défaut ; repli neutre, écrasé par test si besoin.
    (document as any).elementFromPoint = jest.fn(() => null);
  });

  it('créer en glissant sur une case vide ouvre la modale préremplie (début + durée dessinés)', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
    const { container } = render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
    const col = await waitFor(() => {
      const el = container.querySelector('[data-resource-id="court-1"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });

    // Ancre 17:00 (openHour=8 → 480min ; clientY=612 → +540min → 1020min = 17:00 pile).
    fireEvent.mouseDown(col, { clientY: 612 });
    fireEvent.mouseMove(window, { clientY: 612 + 68 }); // +60 min → fin 18:00
    fireEvent.mouseUp(window);

    expect(await screen.findByText("Nouvel événement")).toBeInTheDocument();
    expect(screen.getByDisplayValue('17:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1h' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('déplacer un bloc (même terrain) optimiste + adminRescheduleReservation + toast Annuler qui revert', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
      startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z', // 18:00–19:00 Paris (été)
    })]));
    const { container } = render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    const col = container.querySelector('[data-resource-id="court-1"]') as HTMLElement;
    (document as any).elementFromPoint = jest.fn(() => col);

    fireEvent.mouseDown(block, { clientY: 300 });
    fireEvent.mouseMove(window, { clientX: 0, clientY: 300 + 68 }); // +60 min
    fireEvent.mouseUp(window);

    await waitFor(() => expect(api.adminRescheduleReservation).toHaveBeenCalledWith(
      'club-1', 'rv-1', { resourceId: 'court-1', date: today, startTime: '19:00', endTime: '20:00' }, 'tok',
    ));
    expect(await screen.findByRole('button', { name: 'Annuler' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(api.adminRescheduleReservation).toHaveBeenLastCalledWith(
      'club-1', 'rv-1', { resourceId: 'court-1', date: today, startTime: '18:00', endTime: '19:00' }, 'tok',
    ));
  });

  // Le serveur refuse de déplacer une tenue de place (le joueur est en train de payer ce
  // créneau-là). Sans traduction, le club lisait le code brut « RESERVATION_NOT_CONFIRMED ».
  it('un déplacement refusé par le serveur est expliqué en français, et le bloc revient', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
      startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z',
    })]));
    (api.adminRescheduleReservation as jest.Mock).mockRejectedValueOnce(new Error('RESERVATION_NOT_CONFIRMED'));

    const { container } = render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    const col = container.querySelector('[data-resource-id="court-1"]') as HTMLElement;
    (document as any).elementFromPoint = jest.fn(() => col);

    fireEvent.mouseDown(block, { clientY: 300 });
    fireEvent.mouseMove(window, { clientX: 0, clientY: 300 + 68 });
    fireEvent.mouseUp(window);

    expect(await screen.findByText(/en train d.être payée/i)).toBeInTheDocument();
    expect(screen.queryByText('RESERVATION_NOT_CONFIRMED')).not.toBeInTheDocument();
  });

  it("étirer la poignée basse d'un bloc change la fin sans toucher au début", async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({
      startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z', // 18:00–19:00 Paris
    })]));
    const { container } = render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
    await screen.findByText('Jean Test');
    const handle = container.querySelector('[aria-label="Étirer la durée"]') as HTMLElement;
    expect(handle).not.toBeNull();

    fireEvent.mouseDown(handle, { clientY: 300 });
    fireEvent.mouseMove(window, { clientY: 300 + 34 }); // +30 min → fin 19:30
    fireEvent.mouseUp(window);

    await waitFor(() => expect(api.adminRescheduleReservation).toHaveBeenCalledWith(
      'club-1', 'rv-1', { resourceId: 'court-1', date: today, startTime: '18:00', endTime: '19:30' }, 'tok',
    ));
  });

  it('un déplacement sur un créneau déjà occupé (conflit) est ignoré (pas d\'appel API)', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([
      twoPlayerResa({ id: 'rv-1', startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z' }), // 18:00–19:00
      twoPlayerResa({ id: 'rv-2', startTime: '2099-06-22T17:00:00.000Z', endTime: '2099-06-22T18:00:00.000Z', user: { id: 'u9', firstName: 'Marie', lastName: 'Roy', email: 'm@x.fr' } }), // 19:00–20:00
    ]));
    const { container } = render(<ThemeProvider><AdminPlanningPage /></ThemeProvider>);
    const block = (await screen.findByText('Jean Test')).closest('button') as HTMLElement;
    const col = container.querySelector('[data-resource-id="court-1"]') as HTMLElement;
    (document as any).elementFromPoint = jest.fn(() => col);

    fireEvent.mouseDown(block, { clientY: 300 });
    fireEvent.mouseMove(window, { clientY: 300 + 68 }); // viserait 19:00–20:00 → chevauche rv-2
    fireEvent.mouseUp(window);

    expect(api.adminRescheduleReservation).not.toHaveBeenCalled();
  });
});

describe('création récurrente — périodes d\'exclusion', () => {
  it('transmet excludedPeriods et alerte séparément conflits/exclusions', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
    (api.adminCreateSeries as jest.Mock).mockResolvedValue({
      seriesId: 'series-1', created: 1,
      skipped: [
        { start: '2026-07-19T15:00:00.000Z', reason: 'SLOT_NOT_AVAILABLE' },
        { start: '2026-07-26T15:00:00.000Z', reason: 'SLOT_NOT_AVAILABLE' },
        { start: '2026-08-02', reason: 'EXCLUDED_PERIOD' },
      ],
    });
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    fireEvent.click(await screen.findByRole('switch', { name: /Répéter ce créneau/i }));
    fireEvent.click(screen.getByRole('button', { name: /Début de la période exclue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /Exclure cette période/i }));
    fireEvent.click(screen.getByRole('button', { name: /Créer la série/i }));
    await waitFor(() => expect(api.adminCreateSeries).toHaveBeenCalledWith('club-1', expect.objectContaining({
      excludedPeriods: [{ start: expect.any(String), end: expect.any(String) }],
    }), 'tok'));
    // ⚠️ Le compte rendu ne passe plus par un `alert()` du navigateur : il se pose dans le PIED
    // du dialogue, qui reste ouvert. Une alerte se ferme d’un clic et n’apprend rien à qui doit
    // arbitrer — et depuis l’aperçu, le club a de toute façon déjà lu ces dates avant de créer.
    expect(await screen.findByText(/2 ignorée\(s\) \(créneau déjà pris\)/)).toBeInTheDocument();
    expect(screen.getByText(/1 exclue\(s\) \(période\)/)).toBeInTheDocument();
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});

describe('détail réservation — exclure une période sur la série', () => {
  it('charge les périodes déjà exclues à l\'ouverture, exclut une nouvelle période, affiche le compte annulé', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ seriesId: 'series-1' })]));
    (api.adminGetSeries as jest.Mock).mockResolvedValue({ excludedDates: [{ start: '2026-08-13', end: '2026-08-13' }] });
    (api.adminExcludeSeriesPeriod as jest.Mock).mockResolvedValue({ cancelled: 1 });
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    renderPage();
    await openModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Exclure une période' }));
    expect(await screen.findByText(/Déjà exclu/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Début de la période à exclure/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Exclure$/i }));
    await waitFor(() => expect(api.adminExcludeSeriesPeriod).toHaveBeenCalledWith(
      'club-1', 'series-1', { start: expect.any(String), end: expect.any(String) }, 'tok',
    ));
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('séance(s) future(s) annulée(s)'));
    // Régression : la réservation ouverte peut être celle que l'exclusion vient d'annuler —
    // le panneau de détail doit se fermer plutôt que de continuer à l'afficher comme active.
    await waitFor(() => expect(screen.queryByLabelText('Fermer')).not.toBeInTheDocument());
    alertSpy.mockRestore();
  });

  it('sans seriesId, le bouton « Exclure une période » n\'est pas affiché', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ seriesId: null })]));
    renderPage();
    await openModal();
    expect(screen.queryByRole('button', { name: 'Exclure une période' })).not.toBeInTheDocument();
  });
});

// ⚠️ Le type est LU dans l'en-tête (pastille) et NE SE CHANGE PLUS ici — retiré le 2026-08-24.
// `setReservationType` n'écrit QUE la colonne : passer une réservation en COACHING ne crée aucun
// cours (le bloc coach/élèves est monté sur `selected.lesson`, qui reste null) mais lui fait
// perdre l'encaissement à la part — `isCourt` gate tout le découpage de `CashRegister` —, le
// balayage d'abonnements, les quotas d'abonné, la saisie de score et la relance « résultats à
// saisir ». Ça fabriquait un état qu'AUCUN chemin de création ne produit. Le bon geste est
// « Ajouter » (+ « Cours encadré » pour un vrai cours).
describe('détail réservation — le type est lu, jamais changé', () => {
  it('l\'en-tête nomme le type, et la modale n\'offre aucun moyen d\'en changer', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    await screen.findByText('Jean Test');
    // Barre de filtres de la grille : elle porte déjà les quatre libellés.
    const terrainBefore  = screen.getAllByText('Terrain').length;
    const coachingBefore = screen.getAllByText('Coaching').length;
    await openModal();
    await screen.findByLabelText('Fermer');
    // La modale nomme le type de la réservation (pastille de l'en-tête)…
    expect(screen.getAllByText('Terrain').length).toBe(terrainBefore + 1);
    // …et RIEN d'autre. Compter « Terrain » seul serait creux : les quatre puces d'avant en
    // rendaient une aussi. C'est l'absence de « Coaching » qui distingue la pastille du sélecteur.
    expect(screen.getAllByText('Coaching').length).toBe(coachingBefore);
    expect(screen.queryByRole('button', { name: 'Changer le type' })).not.toBeInTheDocument();
  });

  it('aucun reclassement n\'est jamais envoyé au serveur depuis le planning', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa()]));
    renderPage();
    await openModal();
    await screen.findByLabelText('Fermer');
    expect(api.adminSetReservationType).not.toHaveBeenCalled();
  });
});

// ⚠️ Débiter la carte enregistrée d'un joueur est le seul geste du planning réservé au rang
// ADMIN (`requireClubMember('ADMIN')` sur `no-show-charge`). Le bouton doit donc suivre le
// rang : un STAFF qui le voit prend un 403 au moment du débit, sur un geste irréversible.
describe('détail réservation — facturer une absence (rang ADMIN)', () => {
  const withRole = (role: ClubStaffRole) =>
    render(
      <AdminRoleContext.Provider value={role}>
        <ThemeProvider><AdminPlanningPage /></ThemeProvider>
      </AdminRoleContext.Provider>,
    );

  // ⚠️ `canChargeNoShow` vient du SERVEUR (empreinte + créneau passé + statut) : le client ne
  // redéduit jamais « facturable » d'un statut ou d'une date.
  it('un ADMIN voit le bouton quand le serveur dit la résa facturable', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ canChargeNoShow: true })]));
    withRole('ADMIN');
    await openModal();
    expect(await screen.findByRole('button', { name: /Facturer no-show/i })).toBeInTheDocument();
  });

  it('un STAFF ne le voit pas, même quand le serveur l\'autorise', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ canChargeNoShow: true })]));
    withRole('STAFF');
    await openModal();
    expect(screen.queryByRole('button', { name: /Facturer no-show/i })).not.toBeInTheDocument();
  });

  // ⚠️ La modale annonçait déjà la récidive, mais APRÈS le clic — et comme le décompte porte
  // sur tout le club, le débit précédent n'apparaît nulle part dans la résa qu'on regarde :
  // le club décidait de prélever sur une carte sans savoir qu'il l'avait déjà fait.
  it('la récidive se lit AVANT le clic, à côté du bouton', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ canChargeNoShow: true, organizerNoShowCount: 2 })]));
    withRole('ADMIN');
    await openModal();
    expect(await screen.findByText(/déjà 2 absences facturées à ce joueur/i)).toBeInTheDocument();
  });

  it('aucune récidive : pas de pastille', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ canChargeNoShow: true, organizerNoShowCount: 0 })]));
    withRole('ADMIN');
    await openModal();
    await screen.findByRole('button', { name: /Facturer no-show/i });
    expect(screen.queryByText(/absences? facturées?/i)).not.toBeInTheDocument();
  });

  it('quand le serveur dit non, personne ne le voit', async () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([singleCourt()]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([twoPlayerResa({ canChargeNoShow: false })]));
    withRole('OWNER');
    await openModal();
    expect(screen.queryByRole('button', { name: /Facturer no-show/i })).not.toBeInTheDocument();
  });
});

// ⚠️ Un succès PARTIEL doit se VOIR. Quatre terrains posés sur six, la modale fermée sans un
// mot, et le club croit en avoir six — alors que le serveur a pris la peine de nommer les deux
// manquants (titulaire, joueurs, montant encaissé).
describe('création multi-terrains — le compte rendu', () => {
  const withThreeCourts = () => {
    (api.adminGetResources as jest.Mock).mockResolvedValue([
      singleCourt(),
      { ...singleCourt(), id: 'court-2', name: 'Court 2' },
      { ...singleCourt(), id: 'court-3', name: 'Court 3' },
    ]);
    (api.adminGetReservations as jest.Mock).mockResolvedValue(resp([]));
  };

  const partial = {
    created: [{ id: 'r1' }, { id: 'r3' }],
    skipped: [{
      resourceId: 'court-2', startTime: '2099-06-22T06:00:00.000Z', endTime: '2099-06-22T07:00:00.000Z',
      reservationId: 'busy-1', status: 'CONFIRMED', holderName: 'Marc Dupont', playerCount: 1, paidCents: 2500,
    }],
  };

  it('nomme le terrain qui n a pas pu être posé, et garde la modale ouverte', async () => {
    withThreeCourts();
    (api.adminCreateReservation as jest.Mock).mockResolvedValue(partial);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Court 2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Court 3' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 3 créneaux/ }));

    expect(await screen.findByText('Marc Dupont')).toBeInTheDocument();
    expect(screen.getByText(/25,00/)).toBeInTheDocument();
    expect(screen.getByText(/2 créneaux créés sur 3/)).toBeInTheDocument();
    // La modale reste montée : son titre est toujours là.
    expect(screen.getByText('Nouvel événement')).toBeInTheDocument();
  });

  // ⚠️ Pas de bouton « Libérer » ici : retirer une réservation vendue depuis cet écran est un
  // autre geste, qui n'existe pas encore. Un bouton qui promet ce qu'il ne fait pas est pire.
  it('ne propose pas de libérer la réservation qui gêne', async () => {
    withThreeCourts();
    (api.adminCreateReservation as jest.Mock).mockResolvedValue(partial);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Court 2' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 2 créneaux/ }));
    await screen.findByText('Marc Dupont');
    expect(screen.queryByRole('button', { name: /Libérer/ })).not.toBeInTheDocument();
    // ⚠️ Jamais « Fermer » : le ✕ du DialogShell porte déjà ce nom accessible.
    expect(screen.getByRole('button', { name: 'Terminer' })).toBeInTheDocument();
  });

  it('tout posé : aucun compte rendu, la modale se ferme', async () => {
    withThreeCourts();
    (api.adminCreateReservation as jest.Mock).mockResolvedValue({ created: [{ id: 'r1' }, { id: 'r2' }], skipped: [] });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Court 2' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 2 créneaux/ }));
    await waitFor(() => expect(screen.queryByText('Nouvel événement')).not.toBeInTheDocument());
  });
});
