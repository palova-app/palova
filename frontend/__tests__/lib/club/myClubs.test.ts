import { splitClubsForMenu } from '@/lib/club/myClubs';
import type { PlayerMembership } from '@/lib/api';

function membership(slug: string, over: Partial<PlayerMembership> = {}): PlayerMembership {
  return {
    clubId: `id-${slug}`, slug, isSubscriber: false, status: 'ACTIVE', isFavorite: false,
    club: {
      id: `id-${slug}`, slug, name: slug, city: null, region: null, latitude: null, longitude: null,
      description: null, tagline: null, accentColor: '#000', logoUrl: null, coverImageUrl: null, sports: [], resourceCount: 0,
    },
    ...over,
  };
}

describe('splitClubsForMenu', () => {
  it('extrait le club courant, absent de `rest`', () => {
    const { current, rest } = splitClubsForMenu([membership('paris'), membership('lyon')], 'paris');
    expect(current?.slug).toBe('paris');
    expect(rest.map((m) => m.slug)).toEqual(['lyon']);
  });

  it('hôte plateforme (currentSlug null) : current null, tout dans `rest`', () => {
    const { current, rest } = splitClubsForMenu([membership('paris')], null);
    expect(current).toBeNull();
    expect(rest.map((m) => m.slug)).toEqual(['paris']);
  });

  it("conserve l'ordre reçu du serveur (favoris d'abord) dans `rest`", () => {
    const { rest } = splitClubsForMenu(
      [membership('lyon', { isFavorite: true }), membership('nice'), membership('metz')], null,
    );
    expect(rest.map((m) => m.slug)).toEqual(['lyon', 'nice', 'metz']);
  });

  it('exclut les adhésions BLOCKED', () => {
    const { current, rest } = splitClubsForMenu(
      [membership('paris'), membership('bloque', { status: 'BLOCKED' })], 'paris',
    );
    expect(current?.slug).toBe('paris');
    expect(rest).toEqual([]);
  });

  it('adhésion BLOCKED du club courant : jamais retenue comme `current`', () => {
    const { current } = splitClubsForMenu([membership('paris', { status: 'BLOCKED' })], 'paris');
    expect(current).toBeNull();
  });
});
