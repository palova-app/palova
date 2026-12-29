import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

import { notifyReservationConfirmed } from '../notifications';
import { EMAIL_DEFS } from '../registry';

const club = {
  id: 'club-1', name: 'Padel Arena', slug: 'arena', logoUrl: null, logoWideUrl: null,
  accentColor: '#096aca', timezone: 'Europe/Paris', address: null, city: null,
  contactPhone: null, contactEmail: null,
};

const resa = (over: Record<string, unknown> = {}) => ({
  id: 'resa-1',
  startTime: new Date('2026-07-01T10:00:00Z'),
  endTime: new Date('2026-07-01T11:30:00Z'),
  totalPrice: { toString: () => '25' },
  resource: { name: 'Court 2', club },
  participants: [
    { userId: 'u1', isOrganizer: true, user: { id: 'u1', firstName: 'Marc', email: 'marc@x.fr' } },
  ],
  ...over,
});

/**
 * ⚠️ Trou constaté le 2026-08-10 : réserver et payer un terrain n'envoyait RIEN. L'annulation,
 * le déplacement et le remboursement avaient chacun leur notification ; la confirmation, non.
 * C'est pourtant le seul email que tout joueur attend d'un site de réservation, et la seule
 * trace écrite qu'il garde de son créneau.
 */
describe('notifyReservationConfirmed', () => {
  beforeEach(() => {
    dispatchMock.mockReset();
    prismaMock.clubEmailTemplate?.findUnique?.mockResolvedValue(null as never);
  });

  it('déclare le type au registre, dans le groupe « reservations »', () => {
    expect(EMAIL_DEFS['reservation.confirmed']).toBeDefined();
    expect(EMAIL_DEFS['reservation.confirmed'].group).toBe('reservations');
  });

  it('écrit à l’organisateur, avec un vrai email (pas seulement la cloche)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(resa() as never);

    await notifyReservationConfirmed('resa-1');

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      clubId: 'club-1',
      category: 'MY_GAMES',
      type: 'reservation.confirmed',
      email: expect.objectContaining({ to: 'marc@x.fr' }),
    }));
  });

  it('écrit à CHAQUE joueur de la partie, pas au seul organisateur', async () => {
    // Les partenaires ont réglé leur part : leur créneau les engage autant.
    prismaMock.reservation.findUnique.mockResolvedValue(resa({
      participants: [
        { userId: 'u1', isOrganizer: true, user: { id: 'u1', firstName: 'Marc', email: 'marc@x.fr' } },
        { userId: 'u2', isOrganizer: false, user: { id: 'u2', firstName: 'Léa', email: 'lea@x.fr' } },
      ],
    }) as never);

    await notifyReservationConfirmed('resa-1');

    expect(dispatchMock).toHaveBeenCalledTimes(2);
    expect(dispatchMock.mock.calls.map((c) => c[0].email.to).sort()).toEqual(['lea@x.fr', 'marc@x.fr']);
  });

  it('saute un participant sans compte (place tenue par le club)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(resa({
      participants: [
        { userId: 'u1', isOrganizer: true, user: { id: 'u1', firstName: 'Marc', email: 'marc@x.fr' } },
        { userId: null, isOrganizer: false, user: null },
      ],
    }) as never);

    await notifyReservationConfirmed('resa-1');

    expect(dispatchMock).toHaveBeenCalledTimes(1);
  });

  it('un simulateur de golf s’annonce « Simulateur », jamais « Terrain »', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(resa({
      resource: { name: 'Simulateur 1', club, clubSport: { sport: { key: 'golf-sim', resourceNoun: 'simulateur' } } },
    }) as never);

    await notifyReservationConfirmed('resa-1');

    const html: string = dispatchMock.mock.calls[0][0].email.html;
    expect(html).toMatch(/>\s*Simulateur\s*</);
    expect(html).not.toMatch(/>\s*Terrain\s*</);
  });

  it('ne lève pas si la réservation a disparu entre-temps', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(null as never);
    await expect(notifyReservationConfirmed('resa-1')).resolves.toBeUndefined();
    expect(dispatchMock).not.toHaveBeenCalled();
  });
});
