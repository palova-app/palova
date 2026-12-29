import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { Leaderboard } from '@/components/match/Leaderboard';

// useTheme exige un ThemeProvider (cf. PlayerPills.test.tsx).
const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const clubSports = [
  { id: 'cs1', slotStepMin: 30, durationsMin: [60], sport: { id: 's1', key: 'padel', name: 'Padel', resourceNoun: 'court', defaultSlotStepMin: 30, defaultDurationsMin: [60], icon: null, surfaces: [], published: true, hasLighting: false }, resources: [] },
  { id: 'cs2', slotStepMin: 30, durationsMin: [60], sport: { id: 's2', key: 'tennis', name: 'Tennis', resourceNoun: 'court', defaultSlotStepMin: 30, defaultDurationsMin: [60], icon: null, surfaces: [], published: true, hasLighting: false }, resources: [] },
];
const club = { slug: 'padel-arena', name: 'Padel Arena', clubSports } as any;
const clubSingle = { slug: 'padel-arena', name: 'Padel Arena', clubSports: [clubSports[0]] } as any;

const updateMyProfile = jest.fn();
const getClubLeaderboard = jest.fn();
const getMyProfile = jest.fn();
const getMyRating = jest.fn();
const getMyMatches = jest.fn();
const getRatingHistory = jest.fn();
const getPlayerProfile = jest.fn();
jest.mock('@/lib/api', () => ({
  api: {
    getClubLeaderboard: (...a: any[]) => getClubLeaderboard(...a),
    updateMyProfile: (...a: any[]) => updateMyProfile(...a),
    getMyProfile: (...a: any[]) => getMyProfile(...a),
    getMyRating: (...a: any[]) => getMyRating(...a),
    getMyMatches: (...a: any[]) => getMyMatches(...a),
    getRatingHistory: (...a: any[]) => getRatingHistory(...a),
    getPlayerProfile: (...a: any[]) => getPlayerProfile(...a),
  },
  assetUrl: (u: string | null) => u,
}));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));

function payload(over: any = {}) {
  return {
    sport: 'padel',
    entries: [
      { rank: 1, userId: 'u1', firstName: 'Ana', lastName: 'A', avatarUrl: null, level: 6.2, tier: 'Avancé', matchesPlayed: 30 },
      { rank: 2, userId: 'u2', firstName: 'Bea', lastName: 'B', avatarUrl: null, level: 5.0, tier: 'Confirmé', matchesPlayed: 12 },
    ],
    me: { optedIn: true, ranked: true, rank: 1, level: 6.2, matchesPlayed: 30, matchesToGo: 0, wins: 0, losses: 0, streak: 0 },
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  // Défaut : pas de sport préféré (évite des erreurs dans les tests qui ne le testent pas)
  getMyProfile.mockResolvedValue({ preferredSport: null });
  getMyRating.mockResolvedValue(null);
  getMyMatches.mockResolvedValue([]);
  getRatingHistory.mockResolvedValue([]);
});

// Le pseudo a été retiré du site (2026-07-29) : le payload le porte encore, l'affichage
// non. La fixture GARDE un pseudo exprès — c'est ce qui verrouille le fait qu'il est ignoré.
it('affiche Prénom Nom même si le payload porte un pseudo', async () => {
  getClubLeaderboard.mockResolvedValue(payload({
    entries: [{ rank: 1, userId: 'u1', firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo', avatarUrl: null, level: 6.2, tier: 'Avancé', matchesPlayed: 30 }],
  }));
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  expect(await screen.findByText('Jean Dupont')).toBeInTheDocument();
  expect(screen.queryByText('padlo')).not.toBeInTheDocument();
});

it('affiche les lignes classées dans l ordre', async () => {
  getClubLeaderboard.mockResolvedValue(payload());
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  await screen.findByText('Ana A');
  const names = screen.getAllByTestId('lb-name').map((n) => n.textContent);
  expect(names).toEqual(['Ana A', 'Bea B']);
});

it('un échec réseau affiche un message distinct de « Connectez-vous » + un bouton Réessayer', async () => {
  getClubLeaderboard.mockRejectedValueOnce(new Error('network'));
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  await screen.findByText(/impossible de charger le classement/i);
  expect(screen.queryByText('Connectez-vous pour voir le classement.')).not.toBeInTheDocument();

  getClubLeaderboard.mockResolvedValueOnce(payload());
  fireEvent.click(screen.getByRole('button', { name: /réessayer/i }));
  await screen.findByText('Ana A');
});

it('panneau moi : opt-in mais pas assez de matchs → matchesToGo', async () => {
  getClubLeaderboard.mockResolvedValue(payload({ entries: [], me: { optedIn: true, ranked: false, rank: null, level: 3.4, matchesPlayed: 3, matchesToGo: 2 } }));
  wrap(<Leaderboard club={club} viewerUserId="u9" />);
  await screen.findByText(/Encore 2 matchs/i);
});

it('panneau moi : pas opté → CTA qui appelle updateMyProfile', async () => {
  getClubLeaderboard.mockResolvedValue(payload({ entries: [], me: { optedIn: false, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 5 } }));
  updateMyProfile.mockResolvedValue({});
  getClubLeaderboard.mockResolvedValueOnce(payload({ entries: [], me: { optedIn: false, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 5 } }));
  wrap(<Leaderboard club={club} viewerUserId="u9" />);
  const cta = await screen.findByRole('button', { name: /Apparaître dans le classement/i });
  fireEvent.click(cta);
  await waitFor(() => expect(updateMyProfile).toHaveBeenCalledWith({ showInLeaderboard: true }, 't'));
});

it('état vide quand aucun joueur classé et déjà opté', async () => {
  getClubLeaderboard.mockResolvedValue(payload({ entries: [], me: { optedIn: true, ranked: false, rank: null, level: 6.0, matchesPlayed: 9, matchesToGo: 0 } }));
  wrap(<Leaderboard club={club} viewerUserId="u9" />);
  await screen.findByText(/Aucun joueur classé/i);
});

// ⚠️ Le système de niveau est PADEL uniquement (`sportHasLevels`). Le sélecteur partait des
// sports du club : un club qui vend aussi du tennis proposait « Tennis » dans un sélecteur de
// CLASSEMENT, alors qu'aucun classement de tennis n'existe ni ne peut exister aujourd'hui.
it('un sport sans niveau n’est pas proposé au classement', async () => {
  getMyProfile.mockResolvedValue({ preferredSport: { id: 's2', key: 'tennis', name: 'Tennis' } });
  getClubLeaderboard.mockResolvedValue(payload());
  // Le club vend padel ET tennis…
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  await waitFor(() => expect(getClubLeaderboard).toHaveBeenCalledWith('padel-arena', 't', 'padel'));
  // …mais le classement ne connaît que le padel : il ne reste rien à choisir.
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(getClubLeaderboard).not.toHaveBeenCalledWith('padel-arena', 't', 'tennis');
});

// Le sport préféré ne peut plus imposer un classement qui n'existe pas.
it('un sport préféré sans niveau ne détourne pas le classement', async () => {
  getMyProfile.mockResolvedValue({ preferredSport: { id: 's99', key: 'squash', name: 'Squash' } });
  getClubLeaderboard.mockResolvedValue(payload());
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  await waitFor(() => expect(getClubLeaderboard).toHaveBeenCalledWith('padel-arena', 't', 'padel'));
  expect(screen.queryByRole('combobox')).toBeNull();
});

it("selecteur masque si le club n'a qu'un seul sport", async () => {
  getMyProfile.mockResolvedValue({ preferredSport: null });
  getClubLeaderboard.mockResolvedValue(payload());
  wrap(<Leaderboard club={clubSingle} viewerUserId="u1" />);
  await screen.findByText('Ana A');
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('ma place : rang + niveau + palier lu sur MA ligne, et un lien vers mes stats', async () => {
  getClubLeaderboard.mockResolvedValue(payload({
    me: { optedIn: true, ranked: true, rank: 1, level: 6.2, matchesPlayed: 40, matchesToGo: 0, wins: 18, losses: 7, streak: 3 },
  }));
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  expect(await screen.findByText(/sur 2 au classement/i)).toBeInTheDocument();
  // Le palier vient de l'entrée du classement (u1 = Avancé) : plus besoin d'un getMyRating.
  expect(screen.getByText(/6\.2 Avancé/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Voir mes stats/i })).toHaveAttribute('href', '/me/profile?tab=niveau');
});

// Le classement est du contenu de CLUB. Mes stats perso (niveau, forme, sets, partenaire
// favori) sont parties dans Mon profil › Niveau : elles ne doivent plus être ni affichées
// ici, ni chargées — c'est 3 requêtes de moins sur /parties.
it('ne porte plus le tableau de bord perso ni ses requêtes', async () => {
  getClubLeaderboard.mockResolvedValue(payload({
    me: { optedIn: true, ranked: true, rank: 1, level: 6.2, matchesPlayed: 40, matchesToGo: 0, wins: 18, losses: 7, streak: 3 },
  }));
  wrap(<Leaderboard club={club} viewerUserId="u1" />);
  await screen.findByText(/sur 2 au classement/i);
  expect(screen.queryByText(/Votre jeu/i)).toBeNull();
  expect(screen.queryByText('72 %')).toBeNull();
  expect(screen.queryByText('18 V · 7 D')).toBeNull();
  expect(getMyRating).not.toHaveBeenCalled();
  expect(getMyMatches).not.toHaveBeenCalled();
  expect(getRatingHistory).not.toHaveBeenCalled();
});

it('limite la ladder à 20 lignes et révèle le reste via « Charger plus »', async () => {
  const entries = Array.from({ length: 25 }, (_, i) => (
    { rank: i + 1, userId: `u${i}`, firstName: `Joueur${i}`, lastName: 'X', avatarUrl: null, level: 5, tier: 'Confirmé', matchesPlayed: 10 }
  ));
  getClubLeaderboard.mockResolvedValue(payload({ entries, me: { optedIn: true, ranked: true, rank: 1, level: 5, matchesPlayed: 10, matchesToGo: 0 } }));
  wrap(<Leaderboard club={club} viewerUserId="u0" />);
  await screen.findByText('Joueur0 X');
  expect(screen.getAllByTestId('lb-name')).toHaveLength(20);
  expect(screen.queryByText('Joueur20 X')).not.toBeInTheDocument();
  // Le total affiché dans « ma place » reste le vrai total, pas la tranche visible.
  expect(screen.getByText(/sur 25 au classement/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(await screen.findByText('Joueur24 X')).toBeInTheDocument();
  expect(screen.getAllByTestId('lb-name')).toHaveLength(25);
  expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
});

// ⚠️ La tuile ne rend plus `null` dans ce cas. Elle sert aussi SEULE (variante « ma place »,
// dans mon profil) : muette, elle y laissait une carte vide. Et même dans la ladder, « je ne
// suis pas dedans » n'est dit par l'état vide de la liste que si la liste EST vide — un club
// avec dix classés ne m'expliquait rien.
it('opté sans être encore classé : la tuile le dit au lieu de se taire', async () => {
  getClubLeaderboard.mockResolvedValue(payload({
    entries: [],
    me: { optedIn: true, ranked: false, rank: null, level: 5.0, matchesPlayed: 9, matchesToGo: 0, wins: 0, losses: 0, streak: 0 },
  }));
  wrap(<Leaderboard club={club} viewerUserId="u9" />);
  await screen.findByText(/Aucun joueur classé/i);
  expect(screen.getByText(/pas encore classé dans ce club/i)).toBeInTheDocument();
  expect(screen.queryByText(/sur \d+ au classement/i)).toBeNull();
});

// Le classement ne dit plus seulement QUI est devant, mais ce que chacun devient : progression
// sur 30 jours, activité, et trois lectures de la même liste.
describe('classement vivant', () => {
  const vivant = () => payload({
    entries: [
      { rank: 1, userId: 'u1', firstName: 'Ana', lastName: 'A', avatarUrl: null, level: 6.2, tier: 'Avancé', matchesPlayed: 30, delta30d: 0.1, lastPlayedAt: new Date(Date.now() - 40 * 86400e3).toISOString() },
      { rank: 2, userId: 'u2', firstName: 'Bea', lastName: 'B', avatarUrl: null, level: 5.0, tier: 'Confirmé', matchesPlayed: 12, delta30d: 0.8, lastPlayedAt: new Date(Date.now() - 2 * 86400e3).toISOString() },
    ],
  });

  it('le palier n’est plus répété par ligne : il coiffe son groupe et le compte', async () => {
    getClubLeaderboard.mockResolvedValue(vivant());
    wrap(<Leaderboard club={club} viewerUserId="u1" />);
    await screen.findByText('Ana A');
    // Par `data-testid` : le portrait affiche lui aussi le palier du lecteur, juste au-dessus.
    expect(screen.getAllByTestId('lb-tier').map((n) => n.textContent)).toEqual(['Avancé', 'Confirmé']);
    expect(screen.getAllByText('1 joueur').length).toBeGreaterThan(0);
  });

  it('chaque ligne dit depuis quand la personne n’a pas joué', async () => {
    getClubLeaderboard.mockResolvedValue(vivant());
    wrap(<Leaderboard club={club} viewerUserId="u1" />);
    await screen.findByText('Ana A');
    expect(screen.getByText(/il y a 2 jours/)).toBeInTheDocument();
  });

  // ⚠️ Le rang ne bouge pas d'un tri à l'autre : il reste celui du NIVEAU.
  it('« Qui monte » réordonne la liste sans renuméroter', async () => {
    getClubLeaderboard.mockResolvedValue(vivant());
    wrap(<Leaderboard club={club} viewerUserId="u1" />);
    await screen.findByText('Ana A');
    expect(screen.getAllByTestId('lb-name').map((n) => n.textContent)).toEqual(['Ana A', 'Bea B']);
    fireEvent.click(screen.getByRole('button', { name: 'Qui monte' }));
    expect(screen.getAllByTestId('lb-name').map((n) => n.textContent)).toEqual(['Bea B', 'Ana A']);
    // Bea passe en tête de la lecture « progression » mais reste 2ᵉ au niveau.
    expect(screen.getByText('2')).toBeInTheDocument();
    // Le regroupement par palier cède la place au tri demandé.
    expect(screen.queryByTestId('lb-tier')).toBeNull();
  });

  // Un backend antérieur n'envoie ni progression ni activité : l'écran se tait au lieu
  // d'affirmer « stable » ou d'inventer une date.
  it('sans les champs de mouvement, aucune phrase inventée', async () => {
    getClubLeaderboard.mockResolvedValue(payload());
    wrap(<Leaderboard club={club} viewerUserId="u1" />);
    await screen.findByText('Ana A');
    expect(screen.queryByText('stable')).toBeNull();
    expect(screen.queryByText(/pas joué depuis/)).toBeNull();
  });
});

describe('recherche', () => {
  const manyEntries = Array.from({ length: 25 }, (_, i) => (
    { rank: i + 1, userId: `u${i}`, firstName: `Joueur${i}`, lastName: 'X', avatarUrl: null, level: 5, tier: 'Confirmé', matchesPlayed: 10 }
  ));
  const manyPayload = () => payload({
    entries: manyEntries,
    me: { optedIn: true, ranked: true, rank: 1, level: 5, matchesPlayed: 10, matchesToGo: 0, wins: 0, losses: 0, streak: 0 },
  });
  const typeSearch = (value: string) => {
    fireEvent.change(screen.getByLabelText('Rechercher un joueur'), { target: { value } });
  };

  // ⚠️ LE test de cette rangée : « Joueur24 » est au-delà des 20 lignes rendues. Filtrer la
  // tranche visible au lieu des entrées complètes le rendrait introuvable.
  it('cherche dans TOUTES les entrées, pas seulement les 20 affichées', async () => {
    getClubLeaderboard.mockResolvedValue(manyPayload());
    wrap(<Leaderboard club={club} viewerUserId="u0" />);
    await screen.findByText('Joueur0 X');
    expect(screen.queryByText('Joueur24 X')).not.toBeInTheDocument();
    typeSearch('joueur24');
    expect(screen.getByText('Joueur24 X')).toBeInTheDocument();
    expect(screen.getAllByTestId('lb-name')).toHaveLength(1);
  });

  it('met la liste à plat et retire « Charger plus »', async () => {
    getClubLeaderboard.mockResolvedValue(manyPayload());
    wrap(<Leaderboard club={club} viewerUserId="u0" />);
    await screen.findByText('Joueur0 X');
    expect(screen.getByRole('button', { name: 'Charger plus' })).toBeInTheDocument();
    expect(screen.getByTestId('lb-tier')).toBeInTheDocument();
    typeSearch('joueur1');
    expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('lb-tier')).toBeNull();
  });

  it('sans résultat, le dit en nommant la recherche', async () => {
    getClubLeaderboard.mockResolvedValue(manyPayload());
    wrap(<Leaderboard club={club} viewerUserId="u0" />);
    await screen.findByText('Joueur0 X');
    typeSearch('zoé');
    expect(screen.getByText(/Aucun joueur ne correspond à/)).toBeInTheDocument();
    expect(screen.getByText(/zoé/)).toBeInTheDocument();
    expect(screen.queryByTestId('lb-name')).toBeNull();
  });

  it('effacer la recherche rend l’écran d’origine', async () => {
    getClubLeaderboard.mockResolvedValue(manyPayload());
    wrap(<Leaderboard club={club} viewerUserId="u0" />);
    await screen.findByText('Joueur0 X');
    typeSearch('joueur1');
    fireEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(screen.getAllByTestId('lb-name')).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Charger plus' })).toBeInTheDocument();
  });

  // Au-dessus d'un état vide, un champ de recherche promettrait une liste qui n'existe pas.
  it('pas de champ quand personne n’est classé', async () => {
    getClubLeaderboard.mockResolvedValue(payload({ entries: [], me: { optedIn: true, ranked: false, rank: null, level: 6, matchesPlayed: 9, matchesToGo: 0 } }));
    wrap(<Leaderboard club={club} viewerUserId="u9" />);
    await screen.findByText(/Aucun joueur classé/i);
    expect(screen.queryByLabelText('Rechercher un joueur')).toBeNull();
  });
});

// Le classement complet est du contenu de CLUB : il vit sur /classement. Mon profil n'en garde
// que ma place, et la sortie vers lui.
describe('variante « ma place » (Mon profil › Niveau)', () => {
  it('ne rend que ma ligne, et mène au classement', async () => {
    getClubLeaderboard.mockResolvedValue(payload());
    wrap(<Leaderboard club={club} viewerUserId="u1" variant="mine" />);
    expect(await screen.findByText(/sur 2 au classement/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voir le classement/i })).toHaveAttribute('href', '/classement');
    // Aucune ligne de ladder : ni les autres joueurs, ni moi en tant que ligne.
    expect(screen.queryByTestId('lb-name')).toBeNull();
    expect(screen.queryByText('Bea B')).toBeNull();
  });
});
