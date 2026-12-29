import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReservationPlayersInline } from '../../../components/reservations/ReservationPlayersInline';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    addReservationPlayer: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    removeReservationPlayer: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    setReservationTeams: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    searchClubMembers: jest.fn().mockResolvedValue([]),
    listClubFriends: jest.fn().mockResolvedValue([]),
    setReservationVisibility: jest.fn().mockResolvedValue({ id: 'r1', visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null }),
  },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const now = Date.now();
const future = new Date(now + 48 * 3600e3).toISOString();

const resa = (over: Record<string, unknown> = {}) => ({
  id: 'r1', startTime: future, endTime: future, status: 'CONFIRMED', totalPrice: '25',
  resource: { id: 'res1', name: 'Terrain 1', club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
  capacity: 4,
  participants: [
    { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
    { id: 'p2', userId: 'u2', isOrganizer: false, firstName: 'Ines', lastName: 'B', avatarUrl: null },
  ],
  ...over,
}) as never;

const wrap = (over = {}, onChanged = () => {}) =>
  render(<ThemeProvider><ReservationPlayersInline reservation={resa(over)} token="abc" now={now} onChanged={onChanged} /></ThemeProvider>);

describe('ReservationPlayersInline', () => {
  beforeEach(() => jest.clearAllMocks());

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
  // encore — pour verrouiller qu'il ne remplace plus le nom, ni à l'écran ni en aria-label.
  it('affiche le nom d un participant même quand le payload porte un pseudo', () => {
    wrap({ participants: [
      { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
      { id: 'p2', userId: 'u2', isOrganizer: false, firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo', avatarUrl: null },
    ] });
    expect(screen.getByText('Jean Dupont')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirer Jean Dupont' })).toBeInTheDocument();
  });

  it('affiche un × de retrait sur un joueur non-organisateur, mais pas sur l’organisateur (édition ouverte)', () => {
    wrap();
    expect(screen.getByRole('button', { name: 'Retirer Ines B' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirer Org A' })).not.toBeInTheDocument();
  });

  it('montre le bouton « Ajouter un joueur » quand il reste une place et que l’édition est ouverte, et ajoute via la recherche', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    const onChanged = jest.fn();
    wrap({}, onChanged);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur/ }));
    fireEvent.focus(screen.getByPlaceholderText(/membres/i));
    fireEvent.mouseDown(await screen.findByText('New Player'));
    await waitFor(() => expect(mocked.addReservationPlayer).toHaveBeenCalledWith('r1', 'u-new', 'abc', undefined));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('retire un joueur via le ×', async () => {
    const onChanged = jest.fn();
    wrap({}, onChanged);
    fireEvent.click(screen.getByRole('button', { name: 'Retirer Ines B' }));
    await waitFor(() => expect(mocked.removeReservationPlayer).toHaveBeenCalledWith('r1', 'p2', 'abc'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('quand l’édition est fermée (résa non confirmée), ni bouton d’ajout ni ×', () => {
    wrap({ status: 'PENDING' });
    expect(screen.queryByRole('button', { name: /Ajouter un joueur/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirer Ines B' })).not.toBeInTheDocument();
  });

  // Chemin padel : MatchTeams (terrain) + feuilles.
  const padel = {
    resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
  };

  it("padel : tap joueur → feuille d'actions → Retirer", async () => {
    const onChanged = jest.fn();
    wrap(padel, onChanged);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Ines B' }));
    fireEvent.click(screen.getByRole('button', { name: /Retirer de la partie/ }));
    await waitFor(() => expect(mocked.removeReservationPlayer).toHaveBeenCalledWith('r1', 'p2', 'abc'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  // Mon agenda : la même feuille que sur une partie ouverte — sinon taper un joueur depuis
  // son agenda ne faisait absolument rien.
  it("padel : la feuille d'un autre joueur propose sa fiche et un message", () => {
    wrap(padel);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Ines B' }));
    expect(screen.getByRole('link', { name: 'Voir son profil' })).toHaveAttribute('href', '/joueurs/u2');
    expect(screen.getByRole('button', { name: 'Envoyer un message' })).toBeInTheDocument();
  });

  // Le titulaire de la réservation EST l'organisateur du roster : sa propre cellule ne doit
  // proposer ni sa fiche ni un message à lui-même.
  it("padel : la feuille du titulaire ne propose ni fiche ni message", () => {
    wrap(padel);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Org A' }));
    expect(screen.queryByRole('link', { name: 'Voir son profil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer un message' })).not.toBeInTheDocument();
  });

  it("padel : l'organisateur n'a pas d'action Retirer dans sa feuille", () => {
    wrap(padel);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Org A' }));
    expect(screen.queryByRole('button', { name: /Retirer de la partie/ })).not.toBeInTheDocument();
  });

  it("padel : « + » d'équipe ouvre la feuille d'ajout et l'ajout PORTE la place tapée", async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    const onChanged = jest.fn();
    wrap(padel, onChanged);
    // Org et Ines sont team 1 (défaut) → 2 places libres côté 2.
    fireEvent.click(screen.getAllByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));
    // La feuille d'ajout se referme après le pick (la place visée est libérée).
    expect(screen.queryByPlaceholderText(/Rechercher un membre/)).not.toBeInTheDocument();
    // UN SEUL appel (2026-08-19). La 1re place libre du DOM côté équipe 2 est celle du HAUT,
    // soit D (slot 1) : cette moitié est rendue à l'envers (diagonale du padel).
    await waitFor(() => expect(mocked.addReservationPlayer).toHaveBeenCalledWith(
      'r1', 'u-new', 'abc', { team: 2, slot: 1 }));
    expect(mocked.setReservationTeams).not.toHaveBeenCalled();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("padel : « Passer dans l'équipe 2 » envoie les équipes ET les places (slots)", async () => {
    wrap(padel);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Ines B' }));
    fireEvent.click(screen.getByRole('button', { name: /Passer dans l'équipe 2/ }));
    // Ines (Éq.1 D) part en Éq.2 : sa place D est libre en face → elle la garde (slot 1).
    await waitFor(() => expect(mocked.setReservationTeams).toHaveBeenCalledWith(
      'r1', { 'u-org': 1, u2: 2 }, 'abc', { 'u-org': 0, u2: 1 }));
  });

  it('padel : propose d’ouvrir la partie', () => {
    wrap(padel);
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toBeInTheDocument();
  });

  // ⚠️ Trou trouvé en dev le 2026-08-18. Ces gestes sont des SÉQUENCES de deux appels : quand
  // le second échoue, le premier a déjà écrit en base. Sans rafraîchissement, l'écran gardait sa
  // liste d'AVANT et la map du geste suivant ne couvrait plus tous les participants — le serveur
  // la refusait en bloc (`TEAM_INVALID`), indéfiniment, de plus en plus loin de la vraie cause.
  it('rafraîchit la liste MÊME quand le geste échoue', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    mocked.addReservationPlayer.mockRejectedValue(new Error('GENDER_TEAM_FULL'));
    const onChanged = jest.fn();
    wrap({}, onChanged);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur/ }));
    fireEvent.focus(screen.getByPlaceholderText(/membres/i));
    fireEvent.mouseDown(await screen.findByText('New Player'));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    // Et l'erreur reste lisible : l'état local survit au rafraîchissement du parent.
    expect(await screen.findByText(/un homme et une femme par équipe/)).toBeInTheDocument();
  });

  it('affiche un libellé français pour TEAM_INVALID, jamais le code', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    mocked.addReservationPlayer.mockRejectedValue(new Error('TEAM_INVALID'));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur/ }));
    fireEvent.focus(screen.getByPlaceholderText(/membres/i));
    fireEvent.mouseDown(await screen.findByText('New Player'));

    expect(await screen.findByText(/La composition a changé/)).toBeInTheDocument();
    expect(screen.queryByText('TEAM_INVALID')).not.toBeInTheDocument();
  });

  // Décision d'Emil (2026-08-19) : sur une partie genrée, une place tapée qui contredit la
  // règle se REFUSE — l'arrivant n'est pas placé en face « pour que ça marche ». Le message
  // énonce la règle, et rien n'est écrit.
  it('partie mixte : la place tapée refusée est annoncée, sans placement de repli', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    mocked.addReservationPlayer.mockRejectedValue(new Error('GENDER_TEAM_FULL'));
    wrap({ ...padel, gender: 'MIXED', participants: [
      { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null, team: 1, slot: 0 },
    ] });

    fireEvent.click(screen.getAllByRole('button', { name: /Ajouter un joueur à l'équipe 1/ })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));

    expect(await screen.findByText(/un homme et une femme par équipe/)).toBeInTheDocument();
    expect(mocked.setReservationTeams).not.toHaveBeenCalled();
  });

  // Le remplacement retire AVANT d'ajouter : un refus ne doit pas faire perdre un joueur.
  it('remplacement refusé : l ancien joueur est remis en place', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    mocked.addReservationPlayer.mockRejectedValueOnce(new Error('GENDER_TEAM_FULL'))
      .mockResolvedValue({ id: 'r1', capacity: 4, participants: [] } as never);
    wrap(padel);

    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Ines B' }));
    fireEvent.click(screen.getByRole('button', { name: /Remplacer/ }));
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));

    await waitFor(() => expect(mocked.addReservationPlayer).toHaveBeenCalledTimes(2));
    expect(mocked.addReservationPlayer).toHaveBeenLastCalledWith('r1', 'u2', 'abc', expect.anything());
    expect(await screen.findByText(/un homme et une femme par équipe/)).toBeInTheDocument();
  });

  // ⚠️ Le serveur DÉRIVE déjà les équipes pour TOUT sport à parties ouvertes, tennis compris
  // (`sportHasOpenMatches` / `mapOwnPlayers`) : c'est l'écran qui les jetait et retombait sur la
  // liste plate. Un simple s'ajoutait donc par une recherche nue, là où le padel a son
  // mini-terrain — deux surfaces pour un seul geste.
  const tennis = {
    resource: { id: 'res1', name: 'Tennis Central', sport: { key: 'tennis', name: 'Tennis' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
    capacity: 2,
    participants: [
      { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null, team: 1, slot: 0 },
    ],
  };

  it('tennis : mini-terrain, et la place tapée part AVEC l’ajout', async () => {
    mocked.searchClubMembers.mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }] as never);
    wrap(tennis);
    // Plus de pastille d'ajout à plat : c'est la place libre du terrain qui porte le geste.
    expect(screen.queryByRole('button', { name: /Ajouter un joueur à Tennis Central/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ }));
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));
    await waitFor(() => expect(mocked.addReservationPlayer).toHaveBeenCalledWith('r1', 'u-new', 'abc', { team: 2, slot: 0 }));
  });

  // En simple il n'y a pas de côté : `MatchTeams` masque déjà le repère G/D (`half = 1`), la
  // feuille d'ajout ne doit pas le réintroduire dans son titre.
  it("tennis : la feuille d'ajout nomme l'équipe, jamais une place G/D", async () => {
    wrap(tennis);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ }));
    expect(await screen.findByText('ÉQUIPE 2')).toBeInTheDocument();
  });

  // Non-vacuité du test précédent : en double, la place tapée reste nommée.
  it('padel : la feuille d’ajout nomme la place tapée', async () => {
    wrap(padel);
    fireEvent.click(screen.getAllByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })[0]);
    expect(await screen.findByText('ÉQUIPE 2 · D')).toBeInTheDocument();
  });

  it('hideOpenMatchSettings masque le segmenté « Qui peut rejoindre »', () => {
    render(
      <ThemeProvider>
        <ReservationPlayersInline reservation={resa(padel)} token="abc" now={now} onChanged={() => {}} hideOpenMatchSettings />
      </ThemeProvider>
    );
    expect(screen.queryByRole('button', { name: 'Partie ouverte aux membres' })).not.toBeInTheDocument();
  });
});
