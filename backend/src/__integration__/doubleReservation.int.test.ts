import { prisma } from '../db/prisma';
import { ReservationService } from '../services/reservation/reservation.service';
import { makeClub, plusMinutes, tomorrowAt } from './fixtures';

/**
 * « Zéro double-réservation », 2ᵉ niveau : la transaction Serializable de `confirmReservation`.
 *
 * On saute volontairement le 1ᵉʳ niveau (le verrou Redis de `holdSlot`) en posant les tenues de
 * place directement en base : c'est exactement la situation où le verrou a été perdu (Redis
 * redémarré, clé expirée, ancien format de clé au déploiement) et où la base reste SEULE juge.
 */
const service = new ReservationService();

afterAll(() => prisma.$disconnect());

async function hold(resourceId: string, userId: string, start: Date, minutes: number) {
  return prisma.reservation.create({
    data: {
      resourceId, userId, startTime: start, endTime: plusMinutes(start, minutes),
      totalPrice: 40, status: 'PENDING',
    },
  });
}

describe('deux confirmations simultanées sur le même terrain', () => {
  it.each([1, 2, 3, 4, 5])('créneaux qui se chevauchent : un seul passe (essai %i)', async () => {
    const { resource, users: [a, b] } = await makeClub(2);
    const start = tomorrowAt(18);
    const ra = await hold(resource.id, a.id, start, 90);
    const rb = await hold(resource.id, b.id, plusMinutes(start, 30), 90);

    const results = await Promise.allSettled([
      service.confirmReservation(ra.id, a.id),
      service.confirmReservation(rb.id, b.id),
    ]);

    const ok = results.filter((r) => r.status === 'fulfilled');
    const ko = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(ko).toHaveLength(1);
    expect(ko[0].reason.message).toBe('SLOT_NO_LONGER_AVAILABLE');
    expect(await prisma.reservation.count({ where: { resourceId: resource.id, status: 'CONFIRMED' } })).toBe(1);
  });

  // Garde non-vacante : sans elle, un test qui refuserait TOUT passerait le précédent.
  it('créneaux qui se touchent sans se chevaucher : les deux passent', async () => {
    const { resource, users: [a, b] } = await makeClub(2);
    const start = tomorrowAt(10);
    const ra = await hold(resource.id, a.id, start, 90);
    const rb = await hold(resource.id, b.id, plusMinutes(start, 90), 90);

    await Promise.all([
      service.confirmReservation(ra.id, a.id),
      service.confirmReservation(rb.id, b.id),
    ]);

    expect(await prisma.reservation.count({ where: { resourceId: resource.id, status: 'CONFIRMED' } })).toBe(2);
  });

  it('dix joueurs sur le même créneau en même temps : un seul gagnant', async () => {
    const { resource, users } = await makeClub(10);
    const start = tomorrowAt(20);
    const holds = await Promise.all(users.map((u) => hold(resource.id, u.id, start, 90)));

    const results = await Promise.allSettled(holds.map((h, i) => service.confirmReservation(h.id, users[i].id)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') expect((r.reason as Error).message).toBe('SLOT_NO_LONGER_AVAILABLE');
    }
    expect(await prisma.reservation.count({ where: { resourceId: resource.id, status: 'CONFIRMED' } })).toBe(1);
  });
});
