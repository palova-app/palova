import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { DiscoverMatches } from '@/components/discover/DiscoverMatches';
import type { NationalOpenMatch, MyRating } from '@/lib/api';

const getMyRating = jest.fn();
const getMyProfile = jest.fn();
const joinOpenMatch = jest.fn();
const getOpenMatch = jest.fn();
const updateMyProfile = jest.fn();

jest.mock('@/lib/api', () => ({
  api: {
    getMyRating: (...a: unknown[]) => getMyRating(...a),
    getMyProfile: (...a: unknown[]) => getMyProfile(...a),
    updateMyProfile: (...a: unknown[]) => updateMyProfile(...a),
    joinOpenMatch: (...a: unknown[]) => joinOpenMatch(...a),
    getOpenMatch: (...a: unknown[]) => getOpenMatch(...a),
    // Soldes prépayés du viewer sur le club ouvert — 3ᵉ avenue de règlement (JoinMatchSheet).
    getMyClubPackages: jest.fn().mockResolvedValue([]),
  },
  assetUrl: (p: string | null) => p, // Avatar
}));

let authToken: string | null = null;
jest.mock('@/lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: authToken, clubId: null, ready: true }),
}));

function makeMatch(over: Partial<NationalOpenMatch> = {}): NationalOpenMatch {
  return {
    id: 'm1',
    resourceName: 'Court 1',
    sport: { key: 'padel', name: 'Padel' },
    startTime: '2026-07-08T16:00:00.000Z',
    endTime: '2026-07-08T17:30:00.000Z',
    maxPlayers: 4,
    pricePerPlayer: '6.25',
    spotsLeft: 2,
    full: false,
    targetLevelMin: 4,
    targetLevelMax: 6,
    players: [
      { userId: 'org', firstName: 'Léa', lastName: 'Martin', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
      { userId: 'p2', firstName: 'Tom', lastName: 'Durand', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
    ],
    club: { slug: 'padel-arena-paris', name: 'Padel Arena Paris', city: 'Paris', timezone: 'Europe/Paris', accentColor: '#5e93da', logoUrl: null, latitude: 48.8566, longitude: 2.3522, department: null, departmentCode: null },
    ...over,
  };
}

function makeRating(over: Partial<MyRating> = {}): MyRating {
  return { calibrated: true, level: 6.2, tier: 'Confirmé', isProvisional: false, reliability: 80, matchesPlayed: 12, ...over };
}

const NOW = new Date('2026-07-08T10:00:00.000Z');

const wrap = (props: Partial<React.ComponentProps<typeof DiscoverMatches>> = {}) =>
  render(
    <ThemeProvider>
      <DiscoverMatches
        matches={props.matches !== undefined ? props.matches : [makeMatch()]}
        location={props.location ?? { city: null, deptCodes: [] }}
        coords={props.coords !== undefined ? props.coords : null}
        now={props.now !== undefined ? props.now : NOW}
        onSeeClubs={props.onSeeClubs ?? jest.fn()}
        onCount={props.onCount}
        myClubSlugs={props.myClubSlugs}
        viewerUserId={props.viewerUserId}
      />
    </ThemeProvider>,
  );

// Le tiroir de facettes est replié par défaut ; l'ouvrir avant de toucher une puce.
const openFilters = () => fireEvent.click(screen.getByRole('button', { name: /^Filtres/ }));

beforeEach(() => {
  jest.clearAllMocks();
  authToken = null;
  localStorage.clear(); // les filtres persistent en localStorage → sinon fuite entre tests
  getMyRating.mockResolvedValue(null);
  // Côté DÉJÀ déclaré par défaut : sinon le rattrapage (2026-08-15) s'intercale dans le tunnel
  // « rejoindre » de tous les tests qui ne parlent pas de ça. Un test dédié couvre le cas null.
  getMyProfile.mockResolvedValue({ playingSide: 'LEFT' });
  getOpenMatch.mockResolvedValue(makeMatch());
});

describe('DiscoverMatches', () => {
  it('rend 1 carte par partie, aucun filtre de date par défaut', () => {
    wrap({ matches: [makeMatch({ id: 'm1' }), makeMatch({ id: 'm2', club: { ...makeMatch().club, name: 'Autre club' } })] });
    expect(screen.getByText('Padel Arena Paris')).toBeInTheDocument();
    expect(screen.getByText('Autre club')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('location.city filtre par ville', () => {
    wrap({
      location: { city: 'lyon', deptCodes: [] },
      matches: [
        makeMatch({ id: 'paris', club: { ...makeMatch().club, name: 'Club Paris', city: 'Paris' } }),
        makeMatch({ id: 'lyon', club: { ...makeMatch().club, name: 'Club Lyon', city: 'Lyon' } }),
      ],
    });
    expect(screen.getByText('Club Lyon')).toBeInTheDocument();
    expect(screen.queryByText('Club Paris')).not.toBeInTheDocument();
  });

  it('location.deptCodes filtre par code département', async () => {
    const matchParis = makeMatch({
      id: 'paris',
      club: { ...makeMatch().club, name: 'Padel Paris', city: 'Paris', departmentCode: '75' },
    });
    const matchLyon = makeMatch({
      id: 'lyon',
      club: { ...makeMatch().club, name: 'Padel Lyon', city: 'Lyon', departmentCode: '69' },
    });
    wrap({ matches: [matchParis, matchLyon], location: { city: null, deptCodes: ['69'] } });
    expect(await screen.findByText('Padel Lyon')).toBeInTheDocument();
    expect(screen.queryByText('Padel Paris')).not.toBeInTheDocument();
  });

  it('onCount reçoit le nombre de cartes affichées', async () => {
    const onCount = jest.fn();
    const matchParis = makeMatch({
      id: 'paris',
      club: { ...makeMatch().club, name: 'Padel Paris', city: 'Paris', departmentCode: '75' },
    });
    const matchLyon = makeMatch({
      id: 'lyon',
      club: { ...makeMatch().club, name: 'Padel Lyon', city: 'Lyon', departmentCode: '69' },
    });
    wrap({ matches: [matchParis, matchLyon], location: { city: null, deptCodes: [] }, onCount });
    await screen.findByText('Padel Paris');
    expect(onCount).toHaveBeenLastCalledWith(2);
  });

  it('coords Paris trie Paris avant Lyon et affiche la distance', () => {
    wrap({
      coords: { lat: 48.8566, lng: 2.3522 }, // Paris
      matches: [
        makeMatch({
          id: 'lyon',
          club: { slug: 'club-lyon', name: 'Club Lyon', city: 'Lyon', timezone: 'Europe/Paris', accentColor: '#5e93da', logoUrl: null, latitude: 45.7640, longitude: 4.8357, department: null, departmentCode: null },
        }),
        makeMatch({
          id: 'paris',
          club: { slug: 'club-paris', name: 'Club Paris', city: 'Paris', timezone: 'Europe/Paris', accentColor: '#5e93da', logoUrl: null, latitude: 48.8566, longitude: 2.3522, department: null, departmentCode: null },
        }),
      ],
    });
    const clubNames = screen.getAllByText(/^Club (Lyon|Paris)$/).map((el) => el.textContent);
    expect(clubNames).toEqual(['Club Paris', 'Club Lyon']);
    // Paris à ~0km, Lyon à ~390km : au moins une mention de distance en km.
    expect(screen.getAllByText(/km$/).length).toBeGreaterThan(0);
  });

  // Le filtrage niveau/type/genre/sport/quand lui-même (les prédicats) est couvert par
  // __tests__/lib/match/partiesFilter.test.ts ; la mécanique des puces (ouverture, curseur, Effacer)
  // par __tests__/MatchesFilterBar.test.tsx. Ce qui reste propre à ce composant : le
  // CÂBLAGE (authenticated/myLevel dérivés du rating de CE joueur sur CETTE surface).
  it('anonyme : pas de puce Niveau, et getMyRating jamais appelé', () => {
    authToken = null;
    wrap();
    openFilters();
    expect(screen.queryByRole('button', { name: /Niveau/ })).not.toBeInTheDocument();
    expect(getMyRating).not.toHaveBeenCalled();
  });

  it('connecté (niveau 6.2) : chip « À mon niveau · 5–7 » présente, au clic filtre par niveau', async () => {
    authToken = 'tok';
    getMyRating.mockResolvedValue(makeRating({ level: 6.2 }));
    wrap({
      matches: [
        makeMatch({ id: 'inrange', club: { ...makeMatch().club, name: 'Club dans la fourchette' }, targetLevelMin: 5, targetLevelMax: 7 }),
        makeMatch({ id: 'outrange', club: { ...makeMatch().club, name: 'Club hors fourchette' }, targetLevelMin: 1, targetLevelMax: 2 }),
        makeMatch({ id: 'open', club: { ...makeMatch().club, name: 'Club ouvert à tous' }, targetLevelMin: null, targetLevelMax: null }),
      ],
    });

    await waitFor(() => expect(getMyRating).toHaveBeenCalledWith('tok', 'padel'));
    openFilters();
    fireEvent.click(await screen.findByRole('button', { name: /^Niveau/ }));
    const levelChip = await screen.findByRole('button', { name: 'À mon niveau · 5–7' });

    // Avant le clic : « Tous » est actif par défaut, les 3 parties sont visibles.
    expect(screen.getByText('Club hors fourchette')).toBeInTheDocument();

    fireEvent.click(levelChip);

    expect(screen.queryByText('Club hors fourchette')).not.toBeInTheDocument();
    expect(screen.getByText('Club dans la fourchette')).toBeInTheDocument();
    expect(screen.getByText('Club ouvert à tous')).toBeInTheDocument();
  });

  it('état vide : bouton « Voir les clubs » appelle onSeeClubs', () => {
    const onSeeClubs = jest.fn();
    wrap({ matches: [], onSeeClubs });
    const btn = screen.getByRole('button', { name: /Voir les clubs/ });
    fireEvent.click(btn);
    expect(onSeeClubs).toHaveBeenCalledTimes(1);
  });

  it('plafonne l’affichage à 9 cartes même avec plus de parties disponibles', async () => {
    const onCount = jest.fn();
    const many = Array.from({ length: 15 }, (_, i) =>
      makeMatch({ id: `m${i}`, club: { ...makeMatch().club, name: `Club ${i}` } }),
    );
    wrap({ matches: many, onCount });
    await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(9));
    expect(screen.getAllByRole('link')).toHaveLength(9);
  });

  it('affiche le compteur de résultats', async () => {
    wrap({ matches: [makeMatch({ id: 'm1' }), makeMatch({ id: 'm2', club: { ...makeMatch().club, name: 'Autre club' } })] });
    expect(await screen.findByText('2 parties')).toBeInTheDocument();
  });

  it('matches null → Chargement…', () => {
    wrap({ matches: null });
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
  });

  it('now null → Chargement…', () => {
    wrap({ now: null });
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
  });

  describe('rejoindre depuis le mini-terrain', () => {
    it('anonyme : place libre → invite compte, aucun appel réseau', () => {
      wrap({ matches: [makeMatch()] });
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(screen.getByText('Créer un compte')).toBeInTheDocument();
      expect(joinOpenMatch).not.toHaveBeenCalled();
    });

    it('connecté, dans la fourchette, déjà membre du club : confirmation systématique (montant, sans avertissement)', async () => {
      authToken = 'tok';
      getMyRating.mockResolvedValue(makeRating({ level: 5 }));
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      wrap({ matches: [makeMatch()], myClubSlugs: new Set(['padel-arena-paris']) });
      await waitFor(() => expect(getMyRating).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(await screen.findByText('Rejoindre cette partie')).toBeInTheDocument();
      expect(joinOpenMatch).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(joinOpenMatch).toHaveBeenCalledWith('padel-arena-paris', 'm1', 'tok', { team: 1, slot: 1 }, { settle: 'CLUB' }));
      expect(await screen.findByRole('dialog', { name: 'Vous êtes dans la partie' })).toBeInTheDocument();
    });

    it('club pas encore rejoint : la confirmation le mentionne', async () => {
      authToken = 'tok';
      getMyRating.mockResolvedValue(makeRating({ level: 5 }));
      wrap({ matches: [makeMatch()], myClubSlugs: null });
      await waitFor(() => expect(getMyRating).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(screen.getByText('Vous rejoignez aussi le club Padel Arena Paris.')).toBeInTheDocument();
      expect(joinOpenMatch).not.toHaveBeenCalled();
    });

    // L'échec laisse la feuille OUVERTE et y pose l'erreur : refermée, le message s'afficherait
    // là où le geste n'a pas eu lieu (même règle que l'erreur d'enregistrement d'un dialogue).
    // Rattrapage 2026-08-15 : le côté est obligatoire à l'inscription, mais aucun compte
    // antérieur ne le porte — on le demande alors AVANT de rejoindre, et le serveur peut placer
    // le joueur du bon côté dès ce join.
    it("côté jamais déclaré : la feuille le demande et retient le CTA", async () => {
      authToken = 'tok';
      getMyProfile.mockResolvedValue({ playingSide: null });
      getMyRating.mockResolvedValue(makeRating({ level: 5 }));
      updateMyProfile.mockResolvedValue({});
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      wrap({ matches: [makeMatch()], myClubSlugs: new Set(['padel-arena-paris']) });
      await waitFor(() => expect(getMyRating).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre la partie' }));
      expect(joinOpenMatch).not.toHaveBeenCalled();
      expect(screen.getByText(/De quel côté jouez-vous/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Droite' }));
      fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(updateMyProfile).toHaveBeenCalledWith({ playingSide: 'RIGHT' }, 'tok'));
      await waitFor(() => expect(joinOpenMatch).toHaveBeenCalled());
    });

    it('place déjà prise entre-temps : erreur en français affichée', async () => {
      authToken = 'tok';
      getMyRating.mockResolvedValue(makeRating({ level: 5 }));
      joinOpenMatch.mockRejectedValue(new Error('TEAM_SLOT_TAKEN'));
      wrap({ matches: [makeMatch()], myClubSlugs: new Set(['padel-arena-paris']) });
      await waitFor(() => expect(getMyRating).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre la partie' }));
      expect(await screen.findByText('Cette place est déjà prise.')).toBeInTheDocument();
    });

    it('après avoir rejoint, la place prise affiche le joueur au lieu d\'une « Place libre » grisée', async () => {
      authToken = 'tok';
      getMyRating.mockResolvedValue(makeRating({ level: 5 }));
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      getOpenMatch.mockResolvedValue(makeMatch({
        players: [
          ...makeMatch().players,
          { userId: 'viewer', firstName: 'Emil', lastName: 'Norvilede', avatarUrl: null, isOrganizer: false, team: 1, slot: 1 },
        ],
        spotsLeft: 1,
      }));
      wrap({ matches: [makeMatch()], myClubSlugs: new Set(['padel-arena-paris']), viewerUserId: 'viewer' });
      await waitFor(() => expect(getMyRating).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(getOpenMatch).toHaveBeenCalledWith('padel-arena-paris', 'm1', 'tok'));
      expect(await screen.findByText('Emil Norvilede')).toBeInTheDocument();
      // Seule la place de l'équipe 2 (non rejointe) reste une « Place libre » — celle prise par
      // le viewer affiche désormais son nom, pas un emplacement grisé sans avatar.
      expect(screen.getAllByText('Place libre')).toHaveLength(1);
    });

    it('viewerUserId déjà dans la partie : CTA « Vous jouez », places non tapables', () => {
      wrap({
        matches: [makeMatch({ players: [
          { userId: 'org', firstName: 'Léa', lastName: 'Martin', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
          { userId: 'viewer', firstName: 'Moi', lastName: 'Même', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
        ] })],
        viewerUserId: 'viewer',
      });
      expect(screen.getByText('Vous jouez')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /Rejoindre l'équipe/ })).toHaveLength(0);
    });
  });
});

// La barre de filtres et son juge sont désormais PARTAGÉS avec /parties et le Club-house
// (usePartiesFilters({ scope: 'discover' }), lib/match/partiesFilter.ts) — cf. Task 6 du plan
// 2026-09-09-filtres-parties-trois-surfaces. L'ancien tiroir maison (FacetGroup/FacetChip,
// filterNationalMatches) est supprimé ; ce qui reste propre à cette surface est vérifié ici.
// docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md
describe('DiscoverMatches — sa propre barre de filtres', () => {
  const mParis = makeMatch({ id: 'paris', club: { ...makeMatch().club, name: 'Padel Paris', city: 'Paris' } });
  const mLyon = makeMatch({ id: 'lyon', club: { ...makeMatch().club, name: 'Padel Lyon', city: 'Lyon' } });

  it('la barre partagée remplace l’ancien tiroir de facettes', async () => {
    wrap({ matches: [mParis, mLyon] });
    openFilters();
    expect(await screen.findByRole('button', { name: /Places/ })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Quand/ })).toBeInTheDocument();
  });

  it('un critère posé ici écrit SA clé, pas celles des deux autres surfaces', async () => {
    wrap({ matches: [mParis, mLyon] });
    openFilters();
    fireEvent.click(await screen.findByRole('button', { name: /Genre/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
    await waitFor(() => expect(localStorage.getItem('palova:discover-parties-filters')).not.toBeNull());
    expect(localStorage.getItem('palova:parties-filters')).toBeNull();
    expect(localStorage.getItem('palova:clubhouse-parties-filters')).toBeNull();
  });

  it('le filet : ma propre partie passe malgré un critère qui l’écarte', async () => {
    localStorage.setItem('palova:discover-parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'WOMEN', availability: 'all',
      sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null,
    }));
    const mine = { ...mParis, players: [{ userId: 'u1', firstName: 'Emil', lastName: 'N', avatarUrl: null, isOrganizer: true }] };
    wrap({ matches: [mine, mLyon], viewerUserId: 'u1' });
    expect(await screen.findByText(/1 partie/)).toBeInTheDocument();
  });

  // ⚠️ `showSport` (câblage `sportOptions.length > 1` à DiscoverMatches.tsx) est un affichage
  // de CARTE, pas un filtre : le prédicat lui-même est couvert par partiesFilter.test.ts, et la
  // mécanique de la puce Sport par MatchesFilterBar.test.tsx. L'ancien describe « facette Sport
  // », supprimé avec le tiroir maison, prouvait aussi que la pastille reste affichée sur la
  // carte une fois le flux à 2 sports — rien d'autre ne le vérifie de bout en bout. Cf.
  // OpenMatchRailCard.test.tsx (« pastille sport quand showSport est vrai ») pour la forme
  // exacte de la pastille (`Chip` avec le nom du sport).
  it('flux à 2 sports distincts : la pastille sport de la carte reste affichée', () => {
    wrap({
      matches: [
        makeMatch({ id: 'padel', sport: { key: 'padel', name: 'Padel' } }),
        makeMatch({ id: 'tennis', sport: { key: 'tennis', name: 'Tennis' }, club: { ...makeMatch().club, name: 'Autre club' } }),
      ],
    });
    expect(screen.getByText('Padel')).toBeInTheDocument();
    expect(screen.getByText('Tennis')).toBeInTheDocument();
  });

  // Raccord entre le plafond de CETTE section (MAX_VISIBLE = 9) et le bouton porté par
  // AgendaRail : sans lui, la coupe reste silencieuse — c'est tout l'objet du 2026-09-13.
  it('« Tout voir » lève le plafond de 9 et annonce le total', () => {
    const many = Array.from({ length: 12 }, (_, i) => makeMatch({ id: `m${i}` }));
    wrap({ matches: many });
    expect(screen.getAllByRole('link')).toHaveLength(9);

    fireEvent.click(screen.getByRole('button', { name: 'Tout voir · 12' }));
    expect(screen.getAllByRole('link')).toHaveLength(12);
    expect(screen.getByText(/12 parties/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Réduire' }));
    expect(screen.getAllByRole('link')).toHaveLength(9);
  });
});
