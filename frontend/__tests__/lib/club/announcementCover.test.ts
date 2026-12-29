import { coverFor, hashId, stub, treatmentFor, actionLabel, type CoverInput } from '@/lib/club/announcementCover';

const inp = (over: Partial<CoverInput> = {}): CoverInput => ({
  id: 'a1', kind: 'INFO', imageUrl: null, eventAt: null, validUntil: null, ...over,
});

describe('announcementCover', () => {
  describe('hashId', () => {
    it('est déterministe et différencie deux ids proches', () => {
      expect(hashId('abc')).toBe(hashId('abc'));
      expect(hashId('abc')).not.toBe(hashId('abd'));
    });
  });

  describe('coverFor', () => {
    it('un motif par nature d annonce', () => {
      expect(coverFor(inp({ kind: 'TOURNAMENT' })).motif).toBe('bracket');
      expect(coverFor(inp({ kind: 'INFO' })).motif).toBe('arcs');
      expect(coverFor(inp({ kind: 'OFFER' })).motif).toBe('stripes');
      expect(coverFor(inp({ kind: 'EVENT' })).motif).toBe('grid');
    });

    it('la teinte suit la nature, jamais le hasard', () => {
      expect(coverFor(inp({ kind: 'TOURNAMENT' })).tint).toBe('accent');
      expect(coverFor(inp({ kind: 'INFO' })).tint).toBe('accent');
      expect(coverFor(inp({ kind: 'OFFER' })).tint).toBe('coral');
      expect(coverFor(inp({ kind: 'EVENT' })).tint).toBe('apricot');
    });

    it('le même id donne toujours exactement la même couverture', () => {
      expect(coverFor(inp({ id: 'cl_xyz' }))).toEqual(coverFor(inp({ id: 'cl_xyz' })));
    });

    it('rotate reste dans -6..+6 et density dans 0..2 sur 200 ids', () => {
      for (let i = 0; i < 200; i++) {
        const c = coverFor(inp({ id: `cl_${i}` }));
        expect(c.rotate).toBeGreaterThanOrEqual(-6);
        expect(c.rotate).toBeLessThanOrEqual(6);
        expect([0, 1, 2]).toContain(c.density);
      }
    });

    it('les variantes ne dégénèrent pas en une seule valeur', () => {
      const ids = Array.from({ length: 200 }, (_, i) => `cl_${i}`);
      const rotates = new Set(ids.map((id) => coverFor(inp({ id })).rotate));
      const densities = new Set(ids.map((id) => coverFor(inp({ id })).density));
      expect(rotates.size).toBeGreaterThan(5);
      expect(densities.size).toBe(3);
    });
  });

  describe('stub (la date du talon)', () => {
    it('eventAt → sens « le »', () => {
      expect(stub(inp({ kind: 'EVENT', eventAt: '2026-09-15T12:00:00.000Z' })))
        .toEqual({ iso: '2026-09-15T12:00:00.000Z', sense: 'on' });
    });

    it('une OFFRE sans eventAt retombe sur validUntil, sens « jusqu au »', () => {
      expect(stub(inp({ kind: 'OFFER', validUntil: '2026-09-15T23:59:59.999Z' })))
        .toEqual({ iso: '2026-09-15T23:59:59.999Z', sense: 'until' });
    });

    it('la fin d affichage d un EVENT ne fait PAS un talon (elle ne dit rien de la soirée)', () => {
      expect(stub(inp({ kind: 'EVENT', validUntil: '2026-09-15T23:59:59.999Z' }))).toBeNull();
    });

    it('rien à afficher → null', () => {
      expect(stub(inp({ kind: 'INFO' }))).toBeNull();
    });
  });

  describe('treatmentFor', () => {
    it('une affiche gagne toujours, même sur une offre datée', () => {
      expect(treatmentFor(inp({ kind: 'OFFER', imageUrl: '/u/x.jpg', validUntil: '2026-09-15' }))).toBe('poster');
    });

    it('offre ou event PORTANT une date → billet', () => {
      expect(treatmentFor(inp({ kind: 'OFFER', validUntil: '2026-09-15' }))).toBe('ticket');
      expect(treatmentFor(inp({ kind: 'EVENT', eventAt: '2026-09-15' }))).toBe('ticket');
    });

    it('sans date à mettre sur le talon → couverture générée', () => {
      expect(treatmentFor(inp({ kind: 'OFFER' }))).toBe('cover');
      expect(treatmentFor(inp({ kind: 'EVENT' }))).toBe('cover');
      expect(treatmentFor(inp({ kind: 'EVENT', validUntil: '2026-09-15' }))).toBe('cover');
    });

    it('un tournoi daté reste en couverture générée : son sujet est le tableau, pas un talon', () => {
      expect(treatmentFor(inp({ kind: 'TOURNAMENT', eventAt: '2026-09-15' }))).toBe('cover');
      expect(treatmentFor(inp({ kind: 'INFO' }))).toBe('cover');
    });

    it('chacun des 4 motifs est atteignable par une combinaison réelle (anti-code-mort)', () => {
      const reachable = new Set(
        ([
          inp({ kind: 'TOURNAMENT', eventAt: '2026-09-15' }),
          inp({ kind: 'INFO' }),
          inp({ kind: 'OFFER' }),
          inp({ kind: 'EVENT' }),
        ] as CoverInput[])
          .filter((a) => treatmentFor(a) === 'cover')
          .map((a) => coverFor(a).motif),
      );
      expect(reachable).toEqual(new Set(['bracket', 'arcs', 'stripes', 'grid']));
    });
  });

  describe('actionLabel', () => {
    it('parle la langue de la nature', () => {
      expect(actionLabel('TOURNAMENT')).toBe("Je m'inscris");
      expect(actionLabel('OFFER')).toBe("J'en profite");
      expect(actionLabel('EVENT')).toBe('En savoir plus');
      expect(actionLabel('INFO')).toBe('En savoir plus');
    });
  });
});
