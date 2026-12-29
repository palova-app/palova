import { prisma } from '../db/prisma';
import { ReservationService } from '../services/reservation/reservation.service';
import { makeClub, plusMinutes, tomorrowAt } from './fixtures';

/**
 * « La somme des parts = le prix du terrain », quand le comptoir ajoute des joueurs EN MÊME
 * TEMPS. Chaque ajout relit les parts existantes et les réécrit toutes : sans la transaction
 * Serializable, deux ajouts simultanés partiraient de la même lecture et laisseraient en base
 * des parts calculées pour deux rosters différents — de l'argent que personne ne doit, ou dû
 * deux fois.
 */
const service = new ReservationService();

afterAll(() => prisma.$disconnect());

async function confirmed(resourceId: string, userId: string) {
  const start = tomorrowAt(14);
  return prisma.reservation.create({
    data: {
      resourceId, userId, startTime: start, endTime: plusMinutes(start, 90),
      totalPrice: 40, status: 'CONFIRMED',
    },
  });
}

async function sharesOf(reservationId: string) {
  const rows = await prisma.reservationParticipant.findMany({ where: { reservationId } });
  return { count: rows.length, sumCents: rows.reduce((s, r) => s + Math.round(Number(r.share) * 100), 0) };
}

describe('ajouts de joueurs simultanés au comptoir', () => {
  it.each([1, 2, 3])('trois joueurs ajoutés en même temps : 4 places, 40 € tout rond (essai %i)', async () => {
    const { club, resource, users: [owner, ...others] } = await makeClub(4);
    const r = await confirmed(resource.id, owner.id);

    const results = await Promise.allSettled(others.map((u) => service.addReservationParticipant(r.id, club.id, u.id)));

    expect(results.filter((x) => x.status === 'rejected')).toEqual([]);
    expect(await sharesOf(r.id)).toEqual({ count: 4, sumCents: 4000 });
  });

  it('quatre joueurs pour trois places libres : un refusé, et la somme tient toujours', async () => {
    const { club, resource, users: [owner, ...others] } = await makeClub(5);
    const r = await confirmed(resource.id, owner.id);

    const results = await Promise.allSettled(others.map((u) => service.addReservationParticipant(r.id, club.id, u.id)));

    const ko = results.filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    expect(ko).toHaveLength(1);
    expect(ko[0].reason.message).toBe('TOO_MANY_PLAYERS');
    expect(await sharesOf(r.id)).toEqual({ count: 4, sumCents: 4000 });
  });
});
