import { renderHook } from '@testing-library/react';
import { useLevelSystemEnabled } from '../../../lib/hooks/useLevelSystem';

const clubVal: {
  slug?: string | null;
  club: { levelSystemEnabled?: boolean } | null;
  loading?: boolean;
} = { club: null };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

beforeEach(() => { clubVal.slug = undefined; clubVal.loading = undefined; clubVal.club = null; });

it('true quand club null (rétrocompat)', () => {
  clubVal.club = null;
  expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(true);
});
it('true quand activé', () => {
  clubVal.club = { levelSystemEnabled: true };
  expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(true);
});
it('false quand désactivé', () => {
  clubVal.club = { levelSystemEnabled: false };
  expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(false);
});

// ⚠️ LE piège de ce hook : `ClubProvider` démarre à `club = null` et ne le remplit qu'après
// `api.getClub(slug)`. Répondre « actif » pendant ce temps faisait AFFICHER puis DISPARAÎTRE
// tous les niveaux sur un club qui les a coupés — un clignotement qui se lit comme un bug.
describe('club encore en cours de chargement', () => {
  it('hôte club, club pas encore chargé : le niveau est masqué (pas de clignotement)', () => {
    clubVal.slug = 'padel-arena-paris';
    clubVal.club = null;
    clubVal.loading = true;
    expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(false);
  });

  // Le sens inverse (masqué puis affiché) est acceptable — du contenu qui apparaît est normal
  // sur le web ; du contenu qui s'efface se lit comme une erreur.
  it('une fois le club chargé, la valeur réelle prend le relais', () => {
    clubVal.slug = 'padel-arena-paris';
    clubVal.loading = false;
    clubVal.club = { levelSystemEnabled: true };
    expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(true);
  });

  // Sur l'hôte PLATEFORME il n'y a aucun club à attendre : `loading` y est faux dès le départ,
  // mais on ne veut surtout pas masquer le niveau du joueur, qui est global.
  it('hôte plateforme : le niveau reste actif, même sans club', () => {
    clubVal.slug = null;
    clubVal.club = null;
    clubVal.loading = false;
    expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(true);
  });

  // Échec du fetch (slug posé, chargement terminé, toujours pas de club) : on NE bascule pas
  // en « masqué ». La page est de toute façon dégradée, et c'est le comportement historique.
  it('échec du chargement : rétrocompat, le niveau reste actif', () => {
    clubVal.slug = 'padel-arena-paris';
    clubVal.club = null;
    clubVal.loading = false;
    expect(renderHook(() => useLevelSystemEnabled()).result.current).toBe(true);
  });
});
