import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CashRegister } from '../../../../components/admin/caisse/CashRegister';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { applyOptimisticRefund } from '../../../../lib/caisse/caisse';
import { api, ClubReservation, PaymentMethod } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({
  api: {
    adminAddPayment: jest.fn().mockResolvedValue({ id: 'real-1' }),
    refundPayment: jest.fn().mockResolvedValue({ id: 'rf-1' }),
    adminAssignReservationMember: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminAddReservationParticipant: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminChangeReservationParticipant: jest.fn().mockResolvedValue({ id: 'rv-1' }),
    adminAssignReservationMemberNew: jest.fn().mockResolvedValue({ id: 'rv-1', createdMember: { userId: 'u-new', tempPassword: 'tmp', existed: false } }),
    adminAddReservationParticipantNew: jest.fn().mockResolvedValue({ id: 'rv-1', createdMember: { userId: 'u-new', tempPassword: 'tmp', existed: false } }),
    adminChangeReservationParticipantNew: jest.fn().mockResolvedValue({ id: 'rv-1', createdMember: { userId: 'u-new', tempPassword: 'tmp', existed: false } }),
    adminCreateMember: jest.fn().mockResolvedValue({ tempPassword: null, existed: false, userId: 'u-new' }),
    adminGetMembers: jest.fn().mockResolvedValue([]),
    searchClubMembers: jest.fn().mockResolvedValue([]),
  },
  assetUrl: (u: string | null) => u,
}));

// `outstanding` DÉRIVE de `share`/`paid`, comme le fait le serveur (`payableCents`) — les figer
// indépendamment permettait un `paid` qui ne bouge jamais `outstanding`, un état que l'API réelle
// ne produit jamais.
const part = (id: string, userId: string, first: string, last: string, paid = '0.00', share = '13.00') => {
  const outstandingCents = Math.max(0, Math.round(Number(share) * 100) - Math.round(Number(paid) * 100));
  return {
    id, userId, isOrganizer: false, firstName: first, lastName: last, paid, share,
    outstanding: (outstandingCents / 100).toFixed(2),
  };
};
const rv = (over: Record<string, unknown> = {}): ClubReservation => ({
  id: 'rv-1', resourceId: 'court-1', startTime: '2099-06-22T16:00:00.000Z', endTime: '2099-06-22T17:00:00.000Z',
  status: 'CONFIRMED', type: 'COURT', title: null, totalPrice: '52.00', paidAmount: '0.00', dueAmount: '52.00',
  resource: { id: 'court-1', name: 'Padel int 1' },
  user: { id: 'u0', firstName: 'Jean', lastName: 'Dupont', email: 'j@x.fr' },
  payments: [], participants: [], ...over,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any);

const baseProps = () => ({
  enhanced: false,
  players: 4, due: 5200, members: [], quickMethods: ['CARD', 'VOUCHER', 'CASH'] as PaymentMethod[],
  customMethods: [] as string[],
  packagesByUser: {}, clubId: 'club-1', slug: 'padel-arena-paris', token: 'tok', isDesktop: true, payAtClubOnly: false,
  onChanged: jest.fn(), onOptimisticPay: jest.fn().mockReturnValue('opt:1'),
  onOptimisticRefund: jest.fn(), onOpenDetails: jest.fn(), onCancel: jest.fn(),
  onError: jest.fn(), onSettled: jest.fn(),
});

const renderReg = (r: ClubReservation, props = baseProps()) =>
  render(<ThemeProvider><CashRegister reservation={r} {...props} /></ThemeProvider>);

beforeEach(() => { jest.clearAllMocks(); });
// Le rétablissement des vrais timers appartient au CYCLE, pas au corps du test : un test à
// faux timers qui meurt ne rejoue pas son `useRealTimers()` de fin et contamine tout le fichier.
afterEach(() => { jest.useRealTimers(); });

it('l\'en-tête affiche la DATE du créneau (pas seulement l\'heure) — on sait sur quel jour on encaisse', () => {
  renderReg(rv());
  // même formatage que le composant (fuseau local de la machine → assertion indépendante du fuseau)
  const day = new Date('2099-06-22T16:00:00.000Z').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  expect(screen.getByText(day, { exact: false })).toBeInTheDocument();
});

it('pré-sélectionne la première place non réglée et affiche sa part en grand', () => {
  renderReg(rv());
  const tiles = screen.getAllByRole('checkbox');
  expect(tiles[0]).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByText('1 joueur sélectionné')).toBeInTheDocument();
  expect(screen.getByTestId('cx-total')).toHaveTextContent('13 €');
});

it('tuile sélectionnée mais non payée : pas de pastille ✓ (seul l\'anneau signale la sélection, pour ne pas laisser croire que c\'est réglé)', () => {
  renderReg(rv());
  const tiles = screen.getAllByRole('checkbox');
  expect(tiles[0]).toHaveAttribute('aria-checked', 'true');
  expect(tiles[0].querySelector('span[aria-hidden]')).toBeNull();
});

it('tuile réglée : la pastille ✓ reste affichée', () => {
  const r = rv({
    participants: [part('pt-1', 'u1', 'Léa', 'Roy', '13.00'), part('pt-2', 'u2', 'Max', 'Bo')],
    payments: [{ id: 'p1', amount: '13.00', method: 'CASH', participantId: 'pt-1', payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2099-06-22T15:00:00.000Z', refundedAmount: '0.00', receiptNo: null }],
    paidAmount: '13.00',
  });
  renderReg(r);
  const paidTile = screen.getByRole('checkbox', { name: /Léa Roy/ });
  expect(paidTile.querySelector('span[aria-hidden]')).not.toBeNull();
});

it('multi-sélection : cocher une 2e tuile cumule le montant', () => {
  renderReg(rv());
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  expect(screen.getByText('2 joueurs sélectionnés')).toBeInTheDocument();
  expect(screen.getByTestId('cx-total')).toHaveTextContent('26 €');
});

it('CB sur une multi-sélection : un adminAddPayment PAR place, avec participantId pour les nommées', async () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy'), part('pt-2', 'u2', 'Max', 'Bo')] });
  renderReg(r);
  fireEvent.click(screen.getAllByRole('checkbox')[1]);              // pt-2 s'ajoute à pt-1
  fireEvent.click(screen.getByRole('button', { name: /CB/ }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledTimes(2));
  expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ amount: 13, method: 'CARD', participantId: 'pt-1' }), 'tok');
  expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ amount: 13, method: 'CARD', participantId: 'pt-2' }), 'tok');
});

it('« Tout le reste » sélectionne toutes les places non réglées', () => {
  renderReg(rv());
  fireEvent.click(screen.getByRole('button', { name: /Tout le reste/ }));
  expect(screen.getByText('4 joueurs sélectionnés')).toBeInTheDocument();
  expect(screen.getByTestId('cx-total')).toHaveTextContent('52 €');
});

it('carnet contextuel : visible en mono-sélection quand le joueur a un solde, masqué en multi', () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy'), part('pt-2', 'u2', 'Max', 'Bo')] });
  const props = { ...baseProps(), packagesByUser: { u1: [
    { id: 'pk-1', userId: 'u1', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 3, amountTotal: null, amountRemaining: null, purchasedAt: '', expiresAt: null },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ] } as any };
  renderReg(r, props);
  expect(screen.getByRole('button', { name: /Carnet/ })).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('checkbox')[1]);   // multi → masqué
  expect(screen.queryByRole('button', { name: /Carnet/ })).not.toBeInTheDocument();
});

it('paiement carnet : PACK_CREDIT + sourcePackageId + participantId', async () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy')] });
  const props = { ...baseProps(), packagesByUser: { u1: [
    { id: 'pk-1', userId: 'u1', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 3, amountTotal: null, amountRemaining: null, purchasedAt: '', expiresAt: null },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ] } as any };
  renderReg(r, props);
  fireEvent.click(screen.getByRole('button', { name: /Carnet/ }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ method: 'PACK_CREDIT', sourcePackageId: 'pk-1', participantId: 'pt-1', amount: 13 }), 'tok'));
});

it('accusé de réception après confirmation : le moyen tapé se remplit puis revient au repos', async () => {
  jest.useFakeTimers();
  renderReg(rv());
  const cash = screen.getByRole('button', { name: /Espèces/ });
  const card = screen.getByRole('button', { name: /CB/ });
  // garde non vacante : au repos les deux boutons ont exactement le même fond
  expect(cash.style.background).toBe(card.style.background);
  fireEvent.click(cash);
  await act(async () => { await Promise.resolve(); });
  expect(cash.style.background).not.toBe(card.style.background);
  act(() => { jest.advanceTimersByTime(1500); });
  expect(cash.style.background).toBe(card.style.background);
});

it('toast après encaissement : « Annuler » rembourse (optimiste + réseau) et bloque onSettled', async () => {
  jest.useFakeTimers();
  const props = baseProps();
  renderReg(rv(), props);
  fireEvent.click(screen.getByRole('button', { name: /CB/ }));
  // le toast apparaît avec le lien Annuler
  const undo = await screen.findByRole('button', { name: 'Annuler' });
  // attendre que la file ait persisté le paiement (id réel collecté)
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  fireEvent.click(undo);
  expect(props.onOptimisticRefund).toHaveBeenCalled();
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(api.refundPayment).toHaveBeenCalledWith('club-1', 'real-1',
    expect.objectContaining({ amount: 13 }), 'tok');
  await act(async () => { jest.advanceTimersByTime(7000); });
  expect(props.onSettled).not.toHaveBeenCalled();
  jest.useRealTimers();
});

it('lot qui solde la résa : onSettled appelé à l\'expiration du toast (desktop)', async () => {
  jest.useFakeTimers();
  const props = baseProps();
  renderReg(rv(), props);
  fireEvent.click(screen.getByRole('button', { name: /Tout le reste/ }));
  fireEvent.click(screen.getByRole('button', { name: /CB/ }));
  await screen.findByRole('button', { name: 'Annuler' });
  await act(async () => { await Promise.resolve(); });
  await act(async () => { jest.advanceTimersByTime(7000); });
  expect(props.onSettled).toHaveBeenCalled();
  jest.useRealTimers();
});

it('place réglée : ✓ + moyen + « annuler » qui rembourse le paiement de la place', async () => {
  const r = rv({
    participants: [part('pt-1', 'u1', 'Léa', 'Roy', '13.00'), part('pt-2', 'u2', 'Max', 'Bo')],
    payments: [{ id: 'p1', amount: '13.00', method: 'CASH', participantId: 'pt-1', payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2099-06-22T15:00:00.000Z', refundedAmount: '0.00', receiptNo: null }],
    paidAmount: '13.00',
  });
  const props = baseProps();
  renderReg(r, props);
  expect(screen.getByText('✓ réglé')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'annuler' }));
  expect(props.onOptimisticRefund).toHaveBeenCalledWith(['p1']);
  await waitFor(() => expect(api.refundPayment).toHaveBeenCalledWith('club-1', 'p1',
    expect.objectContaining({ amount: 13 }), 'tok'));
});

it('événement (type EVENT) : pas de tuiles, « Encaisser » règle le reste en anonyme', async () => {
  const r = rv({ type: 'EVENT', totalPrice: '40.00', dueAmount: '40.00' });
  renderReg(r, { ...baseProps(), due: 4000, players: 0 });
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: /CB/ }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ amount: 40, method: 'CARD' }), 'tok'));
  expect((api.adminAddPayment as jest.Mock).mock.calls[0][2].participantId).toBeUndefined();
});

it('résa sans prix (due 0) : bouton « Encaisser un montant… » → onOpenDetails', () => {
  const r = rv({ totalPrice: '0.00', dueAmount: '0.00' });
  const props = baseProps();
  renderReg(r, { ...props, due: 0 });
  fireEvent.click(screen.getByRole('button', { name: /Encaisser un montant/ }));
  expect(props.onOpenDetails).toHaveBeenCalled();
});

it('résa soldée : bandeau ✓ Soldé, pas de boutons de paiement', () => {
  const r = rv({ payments: [{ id: 'p1', amount: '52.00', method: 'CARD', participantId: null, payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null, createdAt: '2099-06-22T15:00:00.000Z', refundedAmount: '0.00', receiptNo: null }], paidAmount: '52.00' });
  renderReg(r);
  expect(screen.getByText(/Soldé/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /CB/ })).not.toBeInTheDocument();
});

it('« associer un membre » sur une place générique ouvre le sélecteur de membre', () => {
  renderReg(rv());
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  expect(screen.getByPlaceholderText(/Rechercher un membre/)).toBeInTheDocument();
});

it('choisir un membre de l\'annuaire associe un participant (résa avec titulaire)', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u9', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  const props = baseProps();
  renderReg(rv(), props);
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  const pick = await screen.findByRole('button', { name: /Nora Kaci/ });
  fireEvent.click(pick);
  await waitFor(() => expect(api.adminAddReservationParticipant).toHaveBeenCalledWith('club-1', 'rv-1', 'u9', 'tok'));
});

it('associer un membre sélectionne (focus) la place tout juste associée', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u9', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  renderReg(rv());
  expect(screen.getAllByRole('checkbox')[0]).toHaveAttribute('aria-checked', 'true');   // place 0 (titulaire) par défaut
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);             // place 1 (1re générique)
  fireEvent.click(await screen.findByRole('button', { name: /Nora Kaci/ }));
  await waitFor(() => expect(api.adminAddReservationParticipant).toHaveBeenCalled());
  const tiles = screen.getAllByRole('checkbox');
  expect(tiles[1]).toHaveAttribute('aria-checked', 'true');
  expect(tiles[0]).toHaveAttribute('aria-checked', 'false');
});

it('cliquer un membre affiche un retour immédiat pendant l\'appel réseau (pas figé)', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u9', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  let resolve!: (v: unknown) => void;
  (api.adminAddReservationParticipant as jest.Mock).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
  renderReg(rv());
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  fireEvent.click(await screen.findByRole('button', { name: /Nora Kaci/ }));
  expect(await screen.findByText('Association…')).toBeInTheDocument();
  await act(async () => { resolve({ id: 'rv-1' }); });
});

it('créer un nouveau joueur l\'associe en UN SEUL appel réseau (endpoint fusionné, pas de refetch annuaire)', async () => {
  renderReg(rv());
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
  fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Jo' } });
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Doe' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jo@x.fr' } });
  fireEvent.click(screen.getByRole('button', { name: /Créer le joueur/ }));
  await waitFor(() => expect(api.adminAddReservationParticipantNew).toHaveBeenCalledWith(
    'club-1', 'rv-1', expect.objectContaining({ firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr' }), 'tok',
  ));
  expect(api.adminCreateMember).not.toHaveBeenCalled();
  expect(api.adminGetMembers).not.toHaveBeenCalled();
});

// ⚠️ Le sexe doit traverser le chemin FUSIONNÉ (créer + associer en un aller-retour) : c'est
// celui qu'emprunte la Caisse. Relayé seulement par `POST /members/create`, il serait perdu en
// silence et le joueur naîtrait `sex: null` — donc refusé à l'entrée d'une partie genrée.
it('le sexe saisi au comptoir part avec la création fusionnée', async () => {
  renderReg(rv());
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
  fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Léa' } });
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Roy' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'l@x.fr' } });
  fireEvent.click(screen.getByRole('button', { name: 'Femme' }));
  fireEvent.click(screen.getByRole('button', { name: /Créer le joueur/ }));
  await waitFor(() => expect(api.adminAddReservationParticipantNew).toHaveBeenCalledWith(
    'club-1', 'rv-1', expect.objectContaining({ sex: 'FEMALE' }), 'tok',
  ));
});

// ⚠️ La feuille est en CALQUE depuis le 2026-09-01 : les tuiles restent montées derrière elle
// (avant, le sélecteur REMPLAÇAIT la tuile et le comptoir perdait de vue qui devait quoi).
it('le sélecteur s\'ouvre en calque, les tuiles restent visibles derrière', () => {
  renderReg(rv());
  const before = screen.getAllByRole('checkbox').length;
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  expect(screen.getByRole('dialog', { name: /Associer un membre/ })).toBeInTheDocument();
  expect(screen.getAllByRole('checkbox')).toHaveLength(before);
});

it('un moyen NOMMÉ par le club est un bouton du comptoir, encaissé en OTHER + son nom en note', async () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy')] });   // pt-1 présélectionné (part 13 €)
  renderReg(r, { ...baseProps(), customMethods: ['Chèque vacances'] });
  // il siège avec les moyens standards, sans rangée « autres » ni saisie libre
  expect(screen.getByRole('button', { name: 'CB' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Chèque vacances' }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ method: 'OTHER', amount: 13, note: 'Chèque vacances', participantId: 'pt-1' }), 'tok'));
});

it('payAtClubOnly : un seul bouton « Encaissé » (moyen CLUB), pas de choix de moyen', async () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy')] });   // pt-1 présélectionné (part 13 €)
  renderReg(r, { ...baseProps(), payAtClubOnly: true });
  expect(screen.queryByRole('button', { name: 'CB' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Espèces' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Encaissé/ }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ method: 'CLUB', amount: 13, participantId: 'pt-1' }), 'tok'));
});

it('associer un joueur force un rechargement complet (onChanged sans résa) → la couverture par abonnement s\'applique', async () => {
  // Une place tout juste associée à un abonné doit devenir « réglé · Abonnement » sans
  // rechargement manuel. Le composant doit donc rappeler onChanged SANS la résa à jour, ce qui
  // déclenche côté page reloadReservations() → autoApplySubscriptions(). Un patch local
  // (onChanged(updated)) laisserait la place « à encaisser » jusqu'au prochain chargement.
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u9', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  const props = baseProps();
  renderReg(rv(), props);
  fireEvent.click(screen.getAllByRole('button', { name: /associer/i })[0]);
  fireEvent.click(await screen.findByRole('button', { name: /Nora Kaci/ }));
  await waitFor(() => expect(api.adminAddReservationParticipant).toHaveBeenCalled());
  await waitFor(() => expect(props.onChanged).toHaveBeenCalled());
  expect(props.onChanged).toHaveBeenCalledWith();                                   // reload complet
  expect(props.onChanged).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'rv-1' }));  // pas un patch local
});

/**
 * « Comment je change un joueur quand il est encaissé ? » — signalé au comptoir.
 * La branche « place réglée » n'offrait que « annuler », qui de surcroît était défait par le
 * balayage d'abonnement : se tromper de joueur après l'avoir encaissé n'avait aucune sortie.
 */
describe('changer un joueur déjà réglé', () => {
  const paidPart = (over: Record<string, unknown> = {}) => ({
    ...part('p1', 'u1', 'Ines', 'Andre', '13.00'), outstanding: '0.00', ...over,
  });
  const paidRv = () => rv({
    participants: [{ ...part('p0', 'u0', 'Jean', 'Dupont'), isOrganizer: true }, paidPart()],
    payments: [{ id: 'pay-1', participantId: 'p1', method: 'CASH', amount: '13.00', refundedAmount: '0.00' }],
    paidAmount: '13.00',
  });

  it('offre « changer » sur une place réglée, en plus d’« annuler »', () => {
    renderReg(paidRv());
    expect(screen.getByRole('button', { name: 'changer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'annuler' })).toBeInTheDocument();
  });

  it('« changer » ouvre le sélecteur de membre, comme sur une place non réglée', () => {
    renderReg(paidRv());
    fireEvent.click(screen.getByRole('button', { name: 'changer' }));
    expect(screen.getByPlaceholderText(/rechercher/i)).toBeInTheDocument();
  });

  // ⚠️ L'organisateur ne se remplace pas (`CANNOT_REMOVE_ORGANIZER` côté serveur) : lui
  // proposer le geste fabriquerait une erreur au clic.
  it('ne propose PAS « changer » sur l’organisateur, même réglé', () => {
    renderReg(rv({
      participants: [{ ...part('p0', 'u0', 'Jean', 'Dupont', '13.00'), isOrganizer: true, outstanding: '0.00' }],
      payments: [{ id: 'pay-1', participantId: 'p0', method: 'CASH', amount: '13.00', refundedAmount: '0.00' }],
      paidAmount: '13.00',
    }));
    expect(screen.queryByRole('button', { name: 'changer' })).not.toBeInTheDocument();
  });
});

it("montant modifiable : le 2ᵉ joueur paie 12 € au lieu de 13 € (décision du 2026-09-28) — part levée, terrain toujours plafonné", async () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy'), part('pt-2', 'u2', 'Max', 'Bo')] });
  renderReg(r);
  fireEvent.click(screen.getAllByRole('checkbox')[0]);               // désélectionne pt-1
  fireEvent.click(screen.getAllByRole('checkbox')[1]);               // sélectionne pt-2 seul
  fireEvent.click(screen.getByRole('button', { name: 'Modifier le montant' }));
  fireEvent.change(screen.getByLabelText('Montant à encaisser'), { target: { value: '15' } });
  expect(screen.getByRole('button', { name: /CB/ })).not.toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /CB/ }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledTimes(1));
  expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
    expect.objectContaining({ amount: 15, method: 'CARD', participantId: 'pt-2', overShare: true }), 'tok');
});

it('efface le montant saisi en changeant de sélection ou de réservation', () => {
  const props = baseProps();
  const initial = rv();
  const { rerender } = renderReg(initial, props);
  fireEvent.click(screen.getByRole('button', { name: 'Modifier le montant' }));
  fireEvent.change(screen.getByLabelText('Montant à encaisser'), { target: { value: '5' } });
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  expect(screen.queryByLabelText('Montant à encaisser')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Modifier le montant' }));
  fireEvent.change(screen.getByLabelText('Montant à encaisser'), { target: { value: '7' } });
  rerender(<ThemeProvider><CashRegister reservation={rv({ id: 'rv-2' })} {...props} /></ThemeProvider>);
  expect(screen.queryByLabelText('Montant à encaisser')).not.toBeInTheDocument();
});

it("montant modifiable : au-delà du reste dû du terrain, l'encaissement est bloqué", () => {
  renderReg(rv());
  fireEvent.click(screen.getByRole('button', { name: 'Modifier le montant' }));
  fireEvent.change(screen.getByLabelText('Montant à encaisser'), { target: { value: '60' } });
  expect(screen.getByRole('button', { name: /CB/ })).toBeDisabled();
});

it("le nom d'un membre mène à sa fiche, sans cocher la case", () => {
  const r = rv({ participants: [part('pt-1', 'u1', 'Léa', 'Roy'), part('pt-2', 'u2', 'Max', 'Bo')] });
  renderReg(r);
  const link = screen.getByRole('link', { name: 'Max Bo' });
  expect(link).toHaveAttribute('href', '/admin/members/u2');
  fireEvent.click(link);
  expect(screen.getByRole('checkbox', { name: /Max Bo/ })).toHaveAttribute('aria-checked', 'false');
});

it('attend les quatre écritures et la relecture serveur avant de dire Soldé, et protège le rechargement', async () => {
  let finishPayment!: (value: { id: string }) => void;
  let finishReload!: () => void;
  const lastPayment = new Promise<{ id: string }>((resolve) => { finishPayment = resolve; });
  const reload = new Promise<void>((resolve) => { finishReload = resolve; });
  (api.adminAddPayment as jest.Mock)
    .mockResolvedValueOnce({ id: 'p1' })
    .mockResolvedValueOnce({ id: 'p2' })
    .mockResolvedValueOnce({ id: 'p3' })
    .mockImplementationOnce(() => lastPayment);
  const props = baseProps();
  props.onChanged.mockImplementation(() => reload);
  const { rerender } = renderReg(rv(), props);
  fireEvent.click(screen.getByRole('button', { name: /Tout le reste/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Espèces' }));
  await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledTimes(4));
  // Le parent a déjà appliqué les quatre paiements optimistes ; le dernier reste en réseau.
  rerender(<ThemeProvider><CashRegister reservation={rv({ paidAmount: '52.00' })} {...props} /></ThemeProvider>);
  expect(screen.queryByText(/Soldé ·/)).not.toBeInTheDocument();
  expect(screen.getByText('Enregistrement des règlements…')).toBeInTheDocument();
  const earlyReload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(earlyReload);
  expect(earlyReload.defaultPrevented).toBe(true);

  await act(async () => { finishPayment({ id: 'p4' }); });
  await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Soldé ·/)).not.toBeInTheDocument();
  await act(async () => { finishReload(); });
  await waitFor(() => expect(screen.getByText(/Soldé · 52 € réglés/)).toBeInTheDocument());
  const idleReload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(idleReload);
  expect(idleReload.defaultPrevented).toBe(false);
});


describe('sélection après annulation d’un règlement', () => {
  const settledReservation = () => rv({
    paidAmount: '52.00',
    participants: [
      part('pt-1', 'u1', 'Chloé', 'Cazals', '13.00'),
      part('pt-2', 'u2', 'Manon', 'Andrieu', '13.00'),
      part('pt-3', 'u3', 'Nicolas', 'Carrère', '13.00'),
    ],
    payments: [
      ...['pt-1', 'pt-2', 'pt-3'].map((participantId, i) => ({
        id: 'pay-' + (i + 1), participantId, amount: '13.00', refundedAmount: '0.00',
        method: 'CARD', createdAt: '2099-06-22T15:00:00.000Z',
      })),
      { id: 'pay-4', participantId: null, payerName: 'Joueur 4', amount: '13.00',
        refundedAmount: '0.00', method: 'CARD', createdAt: '2099-06-22T15:00:00.000Z' },
    ],
  });

  it('resélectionne le dernier joueur remboursé et permet de réencaisser sa part après relecture', async () => {
    const reservation = settledReservation();
    const props = baseProps();
    const view = renderReg(reservation, props);
    const refunded = applyOptimisticRefund(reservation, ['pay-3']);
    props.onOptimisticRefund.mockImplementation(() => {
      view.rerender(<ThemeProvider><CashRegister reservation={refunded} {...props} /></ThemeProvider>);
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nicolas Carrère' }).querySelector('button')!);
    await waitFor(() => expect(api.refundPayment).toHaveBeenCalledWith('club-1', 'pay-3',
      expect.objectContaining({ amount: 13 }), 'tok'));
    expect(screen.getByRole('checkbox', { name: 'Nicolas Carrère' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('cx-total')).toHaveTextContent('13 €');
    view.rerender(<ThemeProvider><CashRegister reservation={{ ...refunded }} {...props} /></ThemeProvider>);
    expect(screen.getByRole('checkbox', { name: 'Nicolas Carrère' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: /CB/ }));
    await waitFor(() => expect(api.adminAddPayment).toHaveBeenCalledWith('club-1', 'rv-1',
      expect.objectContaining({ participantId: 'pt-3', amount: 13, method: 'CARD' }), 'tok'));
  });

  it('conserve un autre joueur déjà sélectionné quand une part est rouverte', () => {
    const reservation = applyOptimisticRefund(settledReservation(), ['pay-2']);
    const props = baseProps();
    const view = renderReg(reservation, props);
    view.rerender(<ThemeProvider><CashRegister reservation={applyOptimisticRefund(reservation, ['pay-3'])} {...props} /></ThemeProvider>);
    expect(screen.getByRole('checkbox', { name: 'Manon Andrieu' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Nicolas Carrère' })).toHaveAttribute('aria-checked', 'false');
  });

  it('respecte une désélection volontaire lors d’une simple relecture', () => {
    const reservation = applyOptimisticRefund(settledReservation(), ['pay-3']);
    const props = baseProps();
    const view = renderReg(reservation, props);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nicolas Carrère' }));
    view.rerender(<ThemeProvider><CashRegister reservation={{ ...reservation }} {...props} /></ThemeProvider>);
    expect(screen.getByRole('checkbox', { name: 'Nicolas Carrère' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('cx-total')).toHaveTextContent('0 €');
  });
});

it('distingue argent reçu et droits consommés dans la présentation commune', () => {
  renderReg(rv({ paidAmount: '26.00', payments: [
    { id: 'cash', amount: '13.00', refundedAmount: '0.00', method: 'CASH' },
    { id: 'sub', amount: '13.00', refundedAmount: '0.00', method: 'SUBSCRIPTION' },
  ] }), { ...baseProps(), enhanced: true });
  expect(screen.getByText('Reçu').nextElementSibling).toHaveTextContent('13 €');
  expect(screen.getByText('Couvert').nextElementSibling).toHaveTextContent('13 €');
  expect(screen.getByRole('button', { name: 'Historique, reçus et options' })).toBeVisible();
});

it('un double clic pendant le réseau ne crée qu’un paiement', async () => {
  let finish!: (p: { id: string }) => void;
  (api.adminAddPayment as jest.Mock).mockImplementationOnce(() => new Promise(r => { finish = r; }));
  renderReg(rv(), { ...baseProps(), enhanced: true });
  const button = screen.getByRole('button', { name: /Espèces/ });
  fireEvent.click(button); fireEvent.click(button);
  await act(async () => { await Promise.resolve(); });
  expect(api.adminAddPayment).toHaveBeenCalledTimes(1);
  expect(button).toBeDisabled();
  await act(async () => finish({ id: 'payment-confirmed' }));
  expect(await screen.findByText(/encaissé$/)).toBeInTheDocument();
});

it('une erreur réseau n’annonce pas une réussite et ne passe pas à la suivante', async () => {
  jest.useFakeTimers();
  (api.adminAddPayment as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const props = { ...baseProps(), enhanced: true };
  renderReg(rv({ paidAmount: '39.00' }), props);
  fireEvent.click(screen.getByRole('button', { name: /Espèces/ }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('alert')).toHaveTextContent('Connexion perdue');
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(props.onSettled).not.toHaveBeenCalled();
  expect(screen.queryByText(/✓ .* encaissé$/)).not.toBeInTheDocument();
});
