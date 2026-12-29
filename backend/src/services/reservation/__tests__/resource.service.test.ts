import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ResourceService } from '../resource.service';

const mockInvalidateAvailability = jest.fn();
jest.mock('../availabilityCache', () => ({
  invalidateClubAvailability: (...a: unknown[]) => mockInvalidateAvailability(...a),
}));

describe('ResourceService', () => {
  let service: ResourceService;
  beforeEach(() => { service = new ResourceService(); mockInvalidateAvailability.mockClear(); });

  describe('createResource', () => {
    it('crée une ressource valide avec horaires par défaut', async () => {
      prismaMock.clubSport.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.resource.create.mockResolvedValue({ id: 'r1' } as any);

      const res = await service.createResource({
        clubId: 'club-demo', clubSportId: 'cs-1', name: 'Terrain 4', price: 30,
      });

      expect(prismaMock.resource.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          clubId: 'club-demo', clubSportId: 'cs-1', name: 'Terrain 4', price: 30, openHour: 8, closeHour: 22,
        }),
      }));
      expect(res.id).toBe('r1');
    });

    // Le client type la réponse en AdminResource (clubSport NON nullable) et peut la pousser
    // telle quelle dans sa liste — c'est ce que fait le wizard d'onboarding. Une projection
    // plus pauvre que celle de la liste lui rend une ressource sans clubSport, qui explose
    // au premier accès (OnboardingWizard : r.clubSport.id).
    it('projette le MÊME DTO que listClubResources', async () => {
      prismaMock.clubSport.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.resource.create.mockResolvedValue({ id: 'r1' } as any);
      prismaMock.resource.findMany.mockResolvedValue([] as any);

      await service.createResource({ clubId: 'club-demo', clubSportId: 'cs-1', name: 'Terrain 4', price: 30 });
      await service.listClubResources('club-demo');

      const createSelect = (prismaMock.resource.create.mock.calls[0][0] as any).select;
      const listSelect = (prismaMock.resource.findMany.mock.calls[0][0] as any).select;
      expect(createSelect).toEqual(listSelect);
      expect(createSelect.clubSport).toBeDefined();
    });

    it('rejette CLUB_SPORT_NOT_FOUND si le clubSport appartient à un autre club (isolation)', async () => {
      prismaMock.clubSport.findUnique.mockResolvedValue({ clubId: 'autre-club' } as any);

      await expect(service.createResource({ clubId: 'club-demo', clubSportId: 'cs-x', name: 'T', price: 30 }))
        .rejects.toThrow('CLUB_SPORT_NOT_FOUND');
      expect(prismaMock.resource.create).not.toHaveBeenCalled();
    });

    it('rejette VALIDATION_ERROR si price <= 0', async () => {
      prismaMock.clubSport.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      await expect(service.createResource({ clubId: 'club-demo', clubSportId: 'cs-1', name: 'T4', price: 0 }))
        .rejects.toThrow('VALIDATION_ERROR');
    });

    it('rejette VALIDATION_ERROR si name vide', async () => {
      await expect(service.createResource({ clubId: 'club-demo', clubSportId: 'cs-1', name: '   ', price: 30 }))
        .rejects.toThrow('VALIDATION_ERROR');
    });
  });

  describe('updateResource (isolation multi-tenant)', () => {
    it('rejette RESOURCE_NOT_FOUND si la ressource appartient à un autre club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'autre-club', openHour: 8, closeHour: 22, price: 25,
      } as any);

      await expect(service.updateResource('r1', 'club-demo', { price: 30 }))
        .rejects.toThrow('RESOURCE_NOT_FOUND');
      expect(prismaMock.resource.update).not.toHaveBeenCalled();
    });

    it('met à jour le tarif (validation sur horaires existants mergés)', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1', price: 28 } as any);

      await service.updateResource('r1', 'club-demo', { price: 28 });

      expect(prismaMock.resource.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'r1' }, data: { price: 28 },
      }));
    });
  });

  describe('deleteResource', () => {
    it('supprime une ressource du club sans réservation ni série', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo' } as any);
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.reservationSeries.count.mockResolvedValue(0);
      prismaMock.resource.delete.mockResolvedValue({ id: 'r1' } as any);

      await service.deleteResource('r1', 'club-demo');

      expect(prismaMock.resource.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
    });

    it('rejette RESOURCE_HAS_RESERVATIONS si des réservations existent', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo' } as any);
      prismaMock.reservation.count.mockResolvedValue(3);
      prismaMock.reservationSeries.count.mockResolvedValue(0);

      await expect(service.deleteResource('r1', 'club-demo')).rejects.toThrow('RESOURCE_HAS_RESERVATIONS');
      expect(prismaMock.resource.delete).not.toHaveBeenCalled();
    });

    it('rejette RESOURCE_HAS_RESERVATIONS si une série récurrente existe', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo' } as any);
      prismaMock.reservation.count.mockResolvedValue(0);
      prismaMock.reservationSeries.count.mockResolvedValue(1);

      await expect(service.deleteResource('r1', 'club-demo')).rejects.toThrow('RESOURCE_HAS_RESERVATIONS');
      expect(prismaMock.resource.delete).not.toHaveBeenCalled();
    });

    it('rejette RESOURCE_NOT_FOUND pour une ressource d un autre club (isolation)', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'autre' } as any);

      await expect(service.deleteResource('r1', 'club-demo')).rejects.toThrow('RESOURCE_NOT_FOUND');
      expect(prismaMock.reservation.count).not.toHaveBeenCalled();
      expect(prismaMock.resource.delete).not.toHaveBeenCalled();
    });
  });

  describe('setResourceActive', () => {
    it('désactive une ressource du club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo' } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1', isActive: false } as any);

      await service.setResourceActive('r1', 'club-demo', false);

      expect(prismaMock.resource.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'r1' }, data: { isActive: false },
      }));
      // Même DTO que la liste : la réponse est réinjectable telle quelle côté client.
      expect((prismaMock.resource.update.mock.calls[0][0] as any).select.clubSport).toBeDefined();
    });

    it('rejette RESOURCE_NOT_FOUND pour une ressource d un autre club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'autre' } as any);
      await expect(service.setResourceActive('r1', 'club-demo', false)).rejects.toThrow('RESOURCE_NOT_FOUND');
    });
  });

  describe('updateResource — fiche (description/sponsorId/photoUrl)', () => {
    it('accepte description/sponsorId/photoUrl et invalide le cache de disponibilité', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25, photoUrl: null,
      } as any);
      prismaMock.sponsor.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1' } as any);

      await service.updateResource('r1', 'club-demo', {
        description: '  Notre terrain central.  ', sponsorId: 'sponsor-1', photoUrl: '/uploads/courts/r1-123.jpg',
      });

      expect(prismaMock.resource.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'r1' },
        data: expect.objectContaining({
          description: 'Notre terrain central.', sponsorId: 'sponsor-1', photoUrl: '/uploads/courts/r1-123.jpg',
        }),
      }));
      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    it('rejette VALIDATION_ERROR si la description dépasse 400 caractères', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);

      await expect(service.updateResource('r1', 'club-demo', { description: 'x'.repeat(401) }))
        .rejects.toThrow('VALIDATION_ERROR');
      expect(prismaMock.resource.update).not.toHaveBeenCalled();
    });

    it('description vide/blanche → null (efface la fiche)', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1' } as any);

      await service.updateResource('r1', 'club-demo', { description: '   ' });

      expect(prismaMock.resource.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ description: null }),
      }));
    });

    it('rejette SPONSOR_NOT_FOUND si le sponsor appartient à un autre club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.sponsor.findUnique.mockResolvedValue({ clubId: 'autre-club' } as any);

      await expect(service.updateResource('r1', 'club-demo', { sponsorId: 'sponsor-x' }))
        .rejects.toThrow('SPONSOR_NOT_FOUND');
      expect(prismaMock.resource.update).not.toHaveBeenCalled();
    });

    it('sponsorId null détache le partenaire sans vérification de propriété', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1' } as any);

      await service.updateResource('r1', 'club-demo', { sponsorId: null });

      expect(prismaMock.sponsor.findUnique).not.toHaveBeenCalled();
      expect(prismaMock.resource.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ sponsorId: null }),
      }));
    });

    // ⚠️ Choix DÉLIBÉRÉ, pas un oubli : le prix ne change pas la grille, seulement son
    // étiquette, et le prix FACTURÉ est recalculé à la tenue de place. Purger à chaque
    // retouche de tarif ruinerait le bénéfice du micro-cache au rush de minuit. L'affichage
    // se répare seul au TTL de 2 s.
    it("n'invalide pas le cache si seuls des champs hors fiche changent (prix)", async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1', price: 30 } as any);

      await service.updateResource('r1', 'club-demo', { price: 30 });

      expect(mockInvalidateAvailability).not.toHaveBeenCalled();
    });

    // ⚠️ La règle est « ce qui change la GRILLE elle-même purge, ce qui change sa décoration
    // attend le TTL ». Le pas des départs et les heures d'ouverture changent quelles cases
    // existent : les laisser dehors était une incohérence, pas un arbitrage. Une grille périmée
    // de 2 s propose alors des créneaux que `holdSlot` refuse en OUT_OF_HOURS.
    it('invalide le cache quand le PAS des départs change (la grille change de forme)', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1' } as any);

      await service.updateResource('r1', 'club-demo', { slotStepMin: 30 });

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });

    // ⚠️ openHour/closeHour ne sont plus la source des horaires, mais restent le REPLI de
    // `resolveWeeklyHours` : sur une base pas encore remplie, ce sont eux qui bornent la grille.
    it('invalide le cache quand les heures de repli changent', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', clubId: 'club-demo', openHour: 8, closeHour: 22, price: 25,
      } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1' } as any);

      await service.updateResource('r1', 'club-demo', { openHour: 7 });

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });
  });

  // Activer ou désactiver un terrain le fait entrer ou sortir de la grille entière — c'est le
  // changement de disponibilité le plus visible qui soit, et il n'invalidait rien.
  describe('setResourceActive', () => {
    it('invalide le cache de disponibilités du club', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo' } as any);
      prismaMock.resource.update.mockResolvedValue({ id: 'r1', isActive: false } as any);

      await service.setResourceActive('r1', 'club-demo', false);

      expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    });
  });

  describe('getPublicResource — fiche', () => {
    it('renvoie photoUrl/description/sponsor projeté', async () => {
      prismaMock.resource.findUnique.mockResolvedValue({
        id: 'r1', isActive: true, photoUrl: '/uploads/courts/r1.jpg', description: 'Terrain central',
        sponsor: { name: 'Decathlon', logoUrl: '/uploads/sponsors/d.png', linkUrl: null },
        club: { status: 'ACTIVE' },
        clubSport: { durationsMin: [90], sport: { name: 'Padel', resourceNoun: 'Court', defaultDurationsMin: [90] } },
      } as any);

      const res = await service.getPublicResource('r1');

      expect(res.photoUrl).toBe('/uploads/courts/r1.jpg');
      expect(res.description).toBe('Terrain central');
      expect(res.sponsor?.name).toBe('Decathlon');
    });
  });

  describe('listPublicResources (galerie /club)', () => {
    it('rejette CLUB_NOT_FOUND si club inconnu/inactif', async () => {
      prismaMock.club.findUnique.mockResolvedValue(null as any);
      await expect(service.listPublicResources('inconnu')).rejects.toThrow('CLUB_NOT_FOUND');
    });

    it('renvoie tous les terrains actifs, avec ou sans fiche, triés par sortOrder', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
      prismaMock.resource.findMany.mockResolvedValue([
        { id: 'r2', name: 'Court 2', attributes: { sortOrder: 1 }, price: 25, offPeakPrice: null,
          photoUrl: null, description: null, sponsor: null, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
        { id: 'r1', name: 'Court 1', attributes: { sortOrder: 0 }, price: 25, offPeakPrice: null,
          photoUrl: '/uploads/courts/r1.jpg', description: 'Central', sponsor: null, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
      ] as any);

      const list = await service.listPublicResources('padel-arena-paris');

      expect(list.map((r) => r.id)).toEqual(['r1', 'r2']);
      expect(list[0].photoUrl).toBe('/uploads/courts/r1.jpg');
      expect(list[1].photoUrl).toBeNull();
    });
  });
});
