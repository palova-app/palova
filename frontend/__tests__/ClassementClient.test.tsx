import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ClassementClient } from '@/app/classement/ClassementClient';

// La page du classement du club (2026-08-11). Elle est la SEULE surface qui rend la ladder :
// le Club-house, /parties et « Ma place » du profil n'en portent que des liens.

const replace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
jest.mock('@/components/layout/ClubNav', () => ({ ClubNav: () => <nav /> }));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));

const getClubLeaderboard = jest.fn();
const getMyProfile = jest.fn();
jest.mock('@/lib/api', () => ({
  api: {
    getClubLeaderboard: (...a: unknown[]) => getClubLeaderboard(...a),
    getMyProfile: (...a: unknown[]) => getMyProfile(...a),
    updateMyProfile: jest.fn(),
    // Le bloc « Votre portrait » de `Leaderboard` va chercher le partenaire favori et les
    // habitudes de jeu dans l'agrégat de la fiche joueur.
    getPlayerProfile: jest.fn().mockResolvedValue({ stats: null }),
  },
  assetUrl: (u: string | null) => u,
}));

let clubCtx: { slug: string | null; club: Record<string, unknown> | null; loading: boolean };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

const padel = { id: 'cs1', sport: { id: 's1', key: 'padel', name: 'Padel' } };
const tennis = { id: 'cs2', sport: { id: 's2', key: 'tennis', name: 'Tennis' } };
const mkClub = (over: Record<string, unknown> = {}) => ({
  id: 'c1', slug: 'demo', name: 'Club Démo', levelSystemEnabled: true, clubSports: [padel], ...over,
});

const wrap = () => render(<ThemeProvider><ClassementClient /></ThemeProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  clubCtx = { slug: 'demo', club: mkClub(), loading: false };
  getMyProfile.mockResolvedValue({ id: 'u1' });
  getClubLeaderboard.mockResolvedValue({
    sport: 'padel',
    entries: [
      { rank: 1, userId: 'u2', firstName: 'Ana', lastName: 'A', avatarUrl: null, level: 6.2, tier: 'Avancé', matchesPlayed: 30 },
      { rank: 2, userId: 'u1', firstName: 'Jean', lastName: 'Dupont', avatarUrl: null, level: 5.5, tier: 'Avancé', matchesPlayed: 20 },
    ],
    me: { optedIn: true, ranked: true, rank: 2, level: 5.5, matchesPlayed: 20, matchesToGo: 0 },
  });
});

it('rend le classement du club, nommé et daté du club courant', async () => {
  wrap();
  expect(await screen.findByRole('heading', { name: 'Classement du club' })).toBeInTheDocument();
  const names = (await screen.findAllByTestId('lb-name')).map((n) => n.textContent);
  expect(names).toEqual(['Ana A', 'Jean Dupont']);
  expect(replace).not.toHaveBeenCalled();
});

// Ma ligne doit se repérer sans la chercher : c'est le seul usage de mon id ici.
it('récupère mon id pour surligner ma ligne', async () => {
  wrap();
  await screen.findAllByTestId('lb-name');
  await waitFor(() => expect(getMyProfile).toHaveBeenCalledWith('t'));
});

// Mêmes bornes que /parties — et pour la même raison : le système de niveau est padel-only,
// et un club qui l'a coupé n'a pas de classement. Servir une page vide n'expliquerait rien.
it('club sans padel : renvoyé à l’accueil du club', async () => {
  clubCtx = { slug: 'demo', club: mkClub({ clubSports: [tennis] }), loading: false };
  wrap();
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  expect(getClubLeaderboard).not.toHaveBeenCalled();
});

it('club qui a coupé le niveau : renvoyé à l’accueil du club', async () => {
  clubCtx = { slug: 'demo', club: mkClub({ levelSystemEnabled: false }), loading: false };
  wrap();
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  expect(getClubLeaderboard).not.toHaveBeenCalled();
});

// ⚠️ `useLevelSystemEnabled` rend `false` TANT QUE le club charge : décider sur cette valeur
// renverrait tout le monde à l'accueil le temps d'un aller-retour réseau.
it('club en cours de chargement : on attend, on ne redirige pas', () => {
  clubCtx = { slug: 'demo', club: null, loading: true };
  wrap();
  expect(replace).not.toHaveBeenCalled();
});
