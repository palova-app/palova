import type { AdminResource, ClubReservation, Coach, Member } from '@/lib/api';
import type { CreateEventModalProps } from '@/components/admin/planning/CreateEventModal';

/**
 * Jeu de props partagé par les suites de la modale de création du planning.
 *
 * ⚠️ Un seul jeu pour les trois suites : trois copies dériveraient au premier champ ajouté, et
 * c'est exactement le genre d'écart qui fait passer un test au vert sur des données mortes.
 */
export const RESOURCES: AdminResource[] = [
  {
    id: 'court-1', name: 'Terrain 1', attributes: {}, isActive: true, price: '26.00', offPeakPrice: null,
    openHour: 8, closeHour: 22, slotStepMin: null, weeklyHours: null, photoUrl: null, description: null, sponsorId: null,
    clubSport: {
      id: 'cs', slotStepMin: null, durationsMin: [90],
      sport: { key: 'padel', name: 'Padel', resourceNoun: 'Terrain', defaultSlotStepMin: 30, defaultDurationsMin: [90], surfaces: [], hasLighting: false },
    },
  } as unknown as AdminResource,
];

export const MEMBERS: Member[] = [
  { id: 'mem-1', userId: 'u1', firstName: 'Jean', lastName: 'Dupont', email: 'j@x.fr', phone: null, isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null },
  { id: 'mem-2', userId: 'u2', firstName: 'Marie', lastName: 'Martin', email: 'm@x.fr', phone: '0611223344', isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null },
] as unknown as Member[];

export const COACHES: Coach[] = [];

/** Une réservation de 10:00 à 11:00 (heure de Paris) sur `court-1` — la cible des tests de conflit. */
export const RESERVATIONS: ClubReservation[] = [
  {
    id: 'rv-busy', resourceId: 'court-1', startTime: '2026-08-22T08:00:00.000Z', endTime: '2026-08-22T09:00:00.000Z',
    status: 'CONFIRMED', type: 'COURT', title: null, totalPrice: '26.00', paidAmount: '0.00',
    resource: { id: 'court-1', name: 'Terrain 1' }, user: { id: 'u7', firstName: 'Hugo', lastName: 'Faure', email: 'h@x.fr' },
    payments: [], participants: [],
  } as unknown as ClubReservation,
];

type Over = Partial<CreateEventModalProps> & { startHour?: number };

/** `over.startHour` place le début ; 10 tombe sur la réservation ci-dessus (donc en conflit). */
export function props(over: Over = {}): CreateEventModalProps {
  const { startHour, ...rest } = over;
  return {
    open: true,
    onClose: jest.fn(),
    resources: RESOURCES,
    members: MEMBERS,
    coaches: COACHES,
    reservationsOfDay: RESERVATIONS,
    gridDate: '2026-08-22',
    peak: null,
    tz: 'Europe/Paris',
    prefill: { resourceId: 'court-1', startHour: startHour ?? 8 },
    busy: false,
    error: null,
    onSubmit: jest.fn(),
    createForResa: jest.fn().mockResolvedValue({ tempPassword: null, existed: false }),
    ...rest,
  };
}
