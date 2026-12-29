import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OpenMatchesShowcase } from '@/components/clubhouse/OpenMatchesShowcase';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { OpenMatch } from '@/lib/api';

const joinOpenMatch = jest.fn();
const getOpenMatch = jest.fn();
jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p, // Avatar
  api: {
    joinOpenMatch: (...a: unknown[]) => joinOpenMatch(...a),
    getOpenMatch: (...a: unknown[]) => getOpenMatch(...a),
    // Soldes prépayés du viewer sur le club ouvert — 3ᵉ avenue de règlement (JoinMatchSheet).
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    // RailJoinModals lit le côté de jeu déclaré du viewer (rattrapage avant de rejoindre).
    getMyProfile: jest.fn().mockResolvedValue({ playingSide: 'LEFT' }),
    updateMyProfile: jest.fn().mockResolvedValue({}),
  },
}));

const CLUB = { slug: 'demo', name: 'Club Démo' };

const match = (over: Partial<OpenMatch>): OpenMatch => ({
  id: 'm1', resourceName: 'Terrain 1', startTime: '2026-07-06T18:00:00Z', endTime: '2026-07-06T19:30:00Z',
  maxPlayers: 4, pricePerPlayer: '6.25', spotsLeft: 3, full: false, viewerIsParticipant: false, viewerIsOrganizer: false,
  players: [{ userId: 'u1', firstName: 'Ana', lastName: 'B', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 }],
  targetLevelMin: 4, targetLevelMax: 6, lastMessageAt: null, unreadCount: 0, messageCount: 0, ...over,
});

const PADEL = { key: 'padel', name: 'Padel' };

const wrap = (matches: OpenMatch[], over: Partial<{ token: string | null; myLevel: number | null; isMember: boolean; levelEnabled: boolean; sportOptions: { key: string; name: string }[] }> = {}) =>
  render(<ThemeProvider>
    <OpenMatchesShowcase matches={matches} timezone="Europe/Paris" club={CLUB}
      token={over.token !== undefined ? over.token : null} myLevel={over.myLevel ?? null} isMember={over.isMember ?? false}
      viewerSide={null} levelEnabled={over.levelEnabled ?? true} sportOptions={over.sportOptions ?? [PADEL]}
      offPeakHours={null} now={null} />
  </ThemeProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  getOpenMatch.mockResolvedValue(match({}));
});

describe('OpenMatchesShowcase', () => {
  it('carte : sièges vides dessinés (maxPlayers - inscrits), niveau, CTA Rejoindre → /parties/[id]', () => {
    wrap([match({})]);
    expect(screen.getAllByTestId('empty-seat')).toHaveLength(3);
    expect(screen.getByText(/Niveau 4 à 6/)).toBeInTheDocument();
    expect(screen.getByText(/3 places/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rejoindre la partie/ })).toHaveAttribute('href', '/parties/m1');
  });

  // L'ancien « Toutes les parties » avait été retiré (doublon avec la nav) ; Emil a demandé le
  // 2026-09-28 un « Tout voir » sur chaque section de l'accueil — il revient sous ce nom.
  it('« Tout voir » mène à la page des parties', () => {
    wrap([match({})]);
    expect(screen.getByRole('link', { name: 'Tout voir' })).toHaveAttribute('href', '/parties');
  });

  it('affiche le genre (Féminine) dans la méta de la carte', () => {
    wrap([match({ gender: 'WOMEN' })]);
    expect(screen.getByText(/Féminine/)).toBeInTheDocument();
  });

  it('1 place restante → chip singulier (urgence)', () => {
    wrap([match({ spotsLeft: 1, players: [
      { userId: 'u1', firstName: 'A', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
      { userId: 'u2', firstName: 'B', lastName: 'B', avatarUrl: null, isOrganizer: false, team: 1, slot: 1 },
      { userId: 'u3', firstName: 'C', lastName: 'C', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
    ] })]);
    expect(screen.getByText('1 place')).toBeInTheDocument();
    expect(screen.getAllByTestId('empty-seat')).toHaveLength(1);
  });

  it('partie complète → chip Complet + CTA « Voir la partie », aucun siège vide', () => {
    wrap([match({ spotsLeft: 0, full: true, players: [
      { userId: 'u1', firstName: 'A', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
      { userId: 'u2', firstName: 'B', lastName: 'B', avatarUrl: null, isOrganizer: false, team: 1, slot: 1 },
      { userId: 'u3', firstName: 'C', lastName: 'C', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
      { userId: 'u4', firstName: 'D', lastName: 'D', avatarUrl: null, isOrganizer: false, team: 2, slot: 1 },
    ] })]);
    expect(screen.getByText('Complet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voir la partie/ })).toHaveAttribute('href', '/parties/m1');
    expect(screen.queryAllByTestId('empty-seat')).toHaveLength(0);
  });

  it('plafond 6 cartes ; rien si aucune partie', () => {
    wrap(Array.from({ length: 8 }, (_, i) => match({ id: `m${i}` })));
    expect(screen.getAllByRole('link', { name: /Rejoindre la partie/ })).toHaveLength(6);
    const { container } = wrap([]);
    expect(container.firstChild).toBeNull();
  });

  it('sans fourchette de niveau, pas de mention Niveau', () => {
    wrap([match({ targetLevelMin: null, targetLevelMax: null })]);
    expect(screen.queryByText(/Niveau/)).not.toBeInTheDocument();
  });

  it('affiche le compteur de résultats', () => {
    wrap([match({})]);
    expect(screen.getByText('1 partie')).toBeInTheDocument();
  });

  it('le compteur reflète le plafond de 6 cartes, pas le total réel', () => {
    wrap(Array.from({ length: 8 }, (_, i) => match({ id: `m${i}` })));
    expect(screen.getByText('6 parties')).toBeInTheDocument();
  });

  describe('rejoindre depuis le mini-terrain', () => {
    it('anonyme : place libre → invite compte, aucun appel réseau', () => {
      wrap([match({})], { token: null });
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(screen.getByText('Créer un compte')).toBeInTheDocument();
      expect(joinOpenMatch).not.toHaveBeenCalled();
    });

    it('connecté, niveau dans la fourchette, déjà membre : confirmation systématique (montant, sans avertissement)', async () => {
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      wrap([match({})], { token: 'tok', myLevel: 5, isMember: true });
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(await screen.findByText('Rejoindre cette partie')).toBeInTheDocument();
      expect(screen.getByText(/6,25/)).toBeInTheDocument();
      expect(joinOpenMatch).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(joinOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'tok', { team: 1, slot: 1 }, { settle: 'CLUB' }));
      expect(await screen.findByRole('dialog', { name: 'Vous êtes dans la partie' })).toBeInTheDocument();
    });

    it('pas encore membre de ce club : confirmation avant de rejoindre', async () => {
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      wrap([match({})], { token: 'tok', myLevel: 5, isMember: false });
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      expect(screen.getByText('Vous rejoignez aussi le club Club Démo.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(joinOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'tok', { team: 1, slot: 1 }, { settle: 'CLUB' }));
    });

    it('après avoir rejoint, la place prise affiche le joueur au lieu d\'une « Place libre » grisée', async () => {
      joinOpenMatch.mockResolvedValue({ id: 'm1' });
      getOpenMatch.mockResolvedValue(match({
        players: [
          ...match({}).players,
          { userId: 'viewer', firstName: 'Emil', lastName: 'Norvilede', avatarUrl: null, isOrganizer: false, team: 1, slot: 1 },
        ],
        spotsLeft: 2,
      }));
      wrap([match({})], { token: 'tok', myLevel: 5, isMember: true });
      fireEvent.click(screen.getByRole('button', { name: "Rejoindre l'équipe 1" }));
      fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre la partie' }));
      await waitFor(() => expect(getOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'tok'));
      expect(await screen.findByText('Emil Norvilede')).toBeInTheDocument();
    });

    it('viewerIsParticipant du match : CTA « Vous jouez », places non tapables', () => {
      wrap([match({ viewerIsParticipant: true })], { token: 'tok', myLevel: 5, isMember: true });
      expect(screen.getByText('Vous jouez')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /Rejoindre l'équipe/ })).toHaveLength(0);
    });
  });
});

// « Ça joue bientôt » porte désormais SA PROPRE barre de filtres (2026-09-09) : les critères
// choisis ici vivent sous leur propre clé (`palova:clubhouse-parties-filters`) et n'ont plus
// rien à voir avec ceux de /parties (`palova:parties-filters`), qui déteignaient jusque-là sur
// cette section sans offrir aucun contrôle pour les défaire (mécanique « Selon vos critères /
// Tout voir » du 2026-09-05, abandonnée). Le filet (mes propres parties) et l'état vide franc
// restent — seule la mécanique d'héritage disparaît.
// docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md
describe('OpenMatchesShowcase — sa propre barre de filtres', () => {
  const m1 = match({ id: 'a' });
  const m2 = match({ id: 'b' });

  it('le tiroir est replié par défaut et s’ouvre au tap', async () => {
    wrap([m1, m2]);
    expect(screen.queryByRole('button', { name: /Quand/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Filtres/ }));
    expect(await screen.findByRole('button', { name: /Quand/ })).toBeInTheDocument();
  });

  it('un critère posé ici écrit SA clé, pas celle de /parties', async () => {
    wrap([m1, m2]);
    fireEvent.click(screen.getByRole('button', { name: /Filtres/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Genre/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
    await waitFor(() => expect(window.localStorage.getItem('palova:clubhouse-parties-filters')).not.toBeNull());
    expect(window.localStorage.getItem('palova:parties-filters')).toBeNull();
  });

  it('les critères de /parties ne déteignent plus ici', async () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'WOMEN', availability: 'all',
      sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null,
    }));
    wrap([m1, m2]); // m1/m2 : aucune n'est féminine
    expect(await screen.findByText(/2 parties/)).toBeInTheDocument();
    expect(screen.queryByText(/Selon vos critères/)).not.toBeInTheDocument();
  });

  it('rien ne correspond : état vide franc, avec le bouton pour s’en sortir', async () => {
    window.localStorage.setItem('palova:clubhouse-parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'WOMEN', availability: 'all',
      sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null,
    }));
    wrap([m1, m2]);
    expect(await screen.findByText(/Aucune partie ne correspond/)).toBeInTheDocument();
    expect(screen.queryByText(/voici tout ce qui se joue/)).not.toBeInTheDocument();
  });

  it('le filet reste : ma propre partie passe malgré un critère qui l’écarte', async () => {
    window.localStorage.setItem('palova:clubhouse-parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'WOMEN', availability: 'all',
      sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null,
    }));
    wrap([{ ...m1, viewerIsParticipant: true }, m2]);
    expect(await screen.findByText(/1 partie/)).toBeInTheDocument();
  });
});
