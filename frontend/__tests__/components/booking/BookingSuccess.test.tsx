import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BookingSuccess } from '../../../components/booking/BookingSuccess';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api, TimeSlot } from '../../../lib/api';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

jest.mock('../../../lib/api', () => ({
  api: {
    getMyReservations:        jest.fn().mockResolvedValue([]),
    setReservationVisibility: jest.fn().mockResolvedValue({ id: 'res-1', visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null }),
    setReservationTeams:      jest.fn(),
    addReservationPlayer:     jest.fn(),
    removeReservationPlayer:  jest.fn(),
    searchClubMembers:        jest.fn().mockResolvedValue([]),
    listClubFriends:          jest.fn().mockResolvedValue([]),
    getMyRating:              jest.fn().mockResolvedValue(null),
    // Sexe du viewer (OpenMatchQuickSwitch) : sert à griser « Féminine » pour un homme.
    // Non renseigné ici → aucune restriction.
    getMyProfile:             jest.fn().mockResolvedValue({ id: 'u1', sex: null }),
    updateMyProfile:          jest.fn().mockResolvedValue({}),
    setMyReservationSlot:     jest.fn().mockResolvedValue({ id: 'res-1' }),
  },
  assetUrl: (u: string | null) => u,
}));

const future = new Date(Date.now() + 48 * 3600e3).toISOString();
const slot: TimeSlot = { startTime: future, endTime: future, available: true, price: '25', offPeak: false };

const myResa = {
  id: 'res-1', startTime: future, endTime: future, status: 'CONFIRMED', totalPrice: '25',
  resource: { id: 'court-1', name: 'Court 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Club', slug: 'club-demo', timezone: 'Europe/Paris' } },
  capacity: 4, visibility: 'PRIVATE',
  participants: [{ id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Alice', lastName: 'Org', avatarUrl: null }],
};

function renderSuccess(overrides: Partial<React.ComponentProps<typeof BookingSuccess>> = {}) {
  return render(
    <ThemeProvider>
      <BookingSuccess reservationId="res-1" token="jwt" summary="À régler au club"
        slot={slot} timezone="Europe/Paris" resourceName="Court 1" duration={60}
        showPartners onDone={jest.fn()} {...overrides} />
    </ThemeProvider>
  );
}

describe('BookingSuccess', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.getMyReservations as jest.Mock).mockResolvedValue([myResa]);
  });

  it('affiche la confirmation, le récap paiement et « Terminé » (onDone)', async () => {
    const onDone = jest.fn();
    renderSuccess({ onDone });
    expect(screen.getByText(/Réservation confirmée/)).toBeInTheDocument();
    expect(screen.getByText(/À régler au club/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Terminé/ }));
    expect(onDone).toHaveBeenCalled();
  });

  it('showPartners → charge la résa et rend le bloc d organisation (équipes + segmenté partie ouverte)', async () => {
    renderSuccess();
    expect(await screen.findByText(/Organisez votre partie/i)).toBeInTheDocument();
    expect(await screen.findByText(/Alice/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'false');
    // UN seul segmenté : `hideOpenMatchSettings` empêche ReservationPlayersInline d'en monter un
    // second juste dessous (les deux surfaces partagent désormais le même gabarit, donc les
    // mêmes noms accessibles — un doublon ferait échouer le getByRole ci-dessus).
    expect(screen.getAllByRole('button', { name: 'Partie ouverte aux membres' })).toHaveLength(1);
    expect(api.getMyReservations).toHaveBeenCalledWith('jwt');
  });

  it('taper « Ouverte » → appelle setReservationVisibility PUBLIC', async () => {
    renderSuccess();
    fireEvent.click(await screen.findByRole('button', { name: 'Partie ouverte aux membres' }));
    // Pas de préférence mémorisée ni de niveau connu (getMyRating → null) : la partie s'ouvre
    // SANS fourchette. ⚠️ Elle partait auparavant avec un « 3 à 5 » que personne n'avait choisi —
    // un défaut propre à cette surface, que la carte de Mon agenda n'avait pas. Depuis la fusion
    // des deux jumeaux en `OpenMatchSettings` (2026-09-12), les deux ouvrent la même partie.
    await waitFor(() => expect(api.setReservationVisibility).toHaveBeenCalledWith(
      'res-1', 'PUBLIC', 'jwt', { competitive: true, matchGender: null, targetLevelMin: null, targetLevelMax: null },
    ));
  });

  it('showPartners=false → pas de fetch ni de bloc d organisation', async () => {
    renderSuccess({ showPartners: false });
    expect(screen.getByText(/Réservation confirmée/)).toBeInTheDocument();
    expect(api.getMyReservations).not.toHaveBeenCalled();
    expect(screen.queryByText(/Organisez votre partie/i)).not.toBeInTheDocument();
  });

  it('échec du fetch → lien « Gérer ma réservation » (jamais d écran d erreur)', async () => {
    (api.getMyReservations as jest.Mock).mockRejectedValue(new Error('NETWORK'));
    renderSuccess();
    expect(await screen.findByRole('link', { name: /Gérer ma réservation/ })).toHaveAttribute('href', '/me/reservations');
    expect(screen.getByText(/Réservation confirmée/)).toBeInTheDocument();
  });

  it('résa introuvable dans la liste → même repli lien', async () => {
    (api.getMyReservations as jest.Mock).mockResolvedValue([]);
    renderSuccess();
    expect(await screen.findByRole('link', { name: /Gérer ma réservation/ })).toBeInTheDocument();
  });
});

// Le côté de jeu se choisit ICI — pas dans le tunnel de paiement (décision d'Emil, 2026-08-16) :
// c'est le moment où l'on organise la partie, et le mini-terrain juste dessous montre le
// déplacement. Rien n'est bloquant : la réservation est déjà confirmée.
describe('BookingSuccess — choix du côté de jeu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.getMyReservations as jest.Mock).mockResolvedValue([myResa]);
  });

  it('askSide → pose la question dans les réglages, écrit le profil ET replace dans CETTE résa', async () => {
    renderSuccess({ askSide: true });
    const question = await screen.findByText(/De quel côté jouez-vous/i);
    // Sa place : sous « Type de partie », au-dessus de « Qui peut rejoindre » (décision d'Emil).
    const before = screen.getByText('Type de partie');
    const after = screen.getByText('Qui peut rejoindre');
    expect(before.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(after.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Droite' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith({ playingSide: 'RIGHT' }, 'jwt'));
    // ⚠️ La place a été posée au HOLD, avant toute question : sans ce replacement, le côté
    // déclaré ne vaudrait que pour les parties SUIVANTES.
    await waitFor(() => expect(api.setMyReservationSlot).toHaveBeenCalledWith('res-1', 1, 'jwt'));
    // Le terrain est rechargé pour montrer le déplacement.
    await waitFor(() => expect(api.getMyReservations).toHaveBeenCalledTimes(2));
  });

  it('« Peu importe » → profil enregistré, aucune place forcée', async () => {
    renderSuccess({ askSide: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Peu importe' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith({ playingSide: 'BOTH' }, 'jwt'));
    expect(api.setMyReservationSlot).not.toHaveBeenCalled();
  });

  it('un enregistrement en échec ne casse pas l écran de succès', async () => {
    (api.updateMyProfile as jest.Mock).mockRejectedValue(new Error('boom'));
    renderSuccess({ askSide: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Gauche' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Gauche' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText(/Réservation confirmée/)).toBeInTheDocument();
  });

  it('sans askSide → aucune question', async () => {
    renderSuccess();
    await screen.findByText(/Organisez votre partie/i);
    expect(screen.queryByText(/De quel côté jouez-vous/i)).not.toBeInTheDocument();
  });
});
