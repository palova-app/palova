import {
  occupantWhere, toSlotConflict, findOccupant, HOLD_EXPIRY_MS, type OccupantRow,
} from '../slotOccupants';

const row = (over: Partial<OccupantRow> = {}): OccupantRow => ({
  id: 'r1',
  resourceId: 'c1',
  status: 'CONFIRMED',
  startTime: new Date('2026-03-14T09:00:00Z'),
  endTime: new Date('2026-03-14T10:30:00Z'),
  user: { firstName: 'Marc', lastName: 'Dupont' },
  participants: [],
  payments: [],
  ...over,
});

describe('occupantWhere', () => {
  const from = new Date('2026-03-14T09:00:00Z');
  const to = new Date('2026-03-14T18:00:00Z');

  it('interroge TOUS les terrains en une fois', () => {
    const w = occupantWhere(['c1', 'c2', 'c3'], from, to);
    expect(w.resourceId).toEqual({ in: ['c1', 'c2', 'c3'] });
  });

  it('ne retient que le chevauchement STRICT : un créneau adjacent n occupe rien', () => {
    const w = occupantWhere(['c1'], from, to);
    // Une résa qui finit pile au début (endTime > startUtc est faux) n'est pas retenue.
    expect(w.startTime).toEqual({ lt: to });
    expect(w.endTime).toEqual({ gt: from });
  });

  it('une tenue de place de plus de dix minutes n occupe plus rien', () => {
    const now = new Date('2026-03-14T12:00:00Z').getTime();
    const w = occupantWhere(['c1'], from, to, now);
    const pending = w.OR.find((c) => c.status === 'PENDING') as { createdAt: { gt: Date } };
    expect(pending.createdAt.gt).toEqual(new Date(now - HOLD_EXPIRY_MS));
    expect(HOLD_EXPIRY_MS).toBe(10 * 60 * 1000);
  });

  it('une annulée n occupe rien : seuls CONFIRMED et PENDING frais sont listés', () => {
    const statuses = occupantWhere(['c1'], from, to).OR.map((c) => c.status);
    expect(statuses).toEqual(['CONFIRMED', 'PENDING']);
  });
});

describe('toSlotConflict', () => {
  it('nomme le titulaire', () => {
    expect(toSlotConflict(row()).holderName).toBe('Marc Dupont');
  });

  it('sans joueur rattaché, le nom est null — c est une réservation du club', () => {
    expect(toSlotConflict(row({ user: null })).holderName).toBeNull();
  });

  it('compte les joueurs, pour qu une partie ouverte dise combien de gens elle touche', () => {
    expect(toSlotConflict(row({ participants: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }] })).playerCount).toBe(3);
  });

  it('le montant est NET du remboursé', () => {
    const c = toSlotConflict(row({ payments: [{ amount: 25, refundedAmount: 10 }] }));
    expect(c.paidCents).toBe(1500);
  });

  it('additionne plusieurs paiements', () => {
    const c = toSlotConflict(row({ payments: [{ amount: 12.5, refundedAmount: 0 }, { amount: 12.5, refundedAmount: 0 }] }));
    expect(c.paidCents).toBe(2500);
  });

  it('un montant illisible vaut 0, jamais NaN', () => {
    const c = toSlotConflict(row({ payments: [{ amount: 'oups', refundedAmount: null }] }));
    expect(c.paidCents).toBe(0);
  });

  it('porte le statut, pour que l écran distingue une tenue de place', () => {
    expect(toSlotConflict(row({ status: 'PENDING' })).status).toBe('PENDING');
  });
});

describe('findOccupant', () => {
  const rows = [
    row({ id: 'a', resourceId: 'c1', startTime: new Date('2026-03-14T09:00:00Z'), endTime: new Date('2026-03-14T10:30:00Z') }),
    row({ id: 'b', resourceId: 'c2', startTime: new Date('2026-03-14T14:00:00Z'), endTime: new Date('2026-03-14T15:30:00Z') }),
  ];

  it('trouve l occupant du BON terrain', () => {
    const hit = findOccupant(rows, 'c2', new Date('2026-03-14T14:00:00Z'), new Date('2026-03-14T15:00:00Z'));
    expect(hit?.id).toBe('b');
  });

  it('ne confond pas deux terrains à la même heure', () => {
    const hit = findOccupant(rows, 'c3', new Date('2026-03-14T09:00:00Z'), new Date('2026-03-14T10:00:00Z'));
    expect(hit).toBeUndefined();
  });

  it('un créneau ADJACENT ne chevauche pas', () => {
    const hit = findOccupant(rows, 'c1', new Date('2026-03-14T10:30:00Z'), new Date('2026-03-14T12:00:00Z'));
    expect(hit).toBeUndefined();
  });

  it('un chevauchement partiel compte', () => {
    const hit = findOccupant(rows, 'c1', new Date('2026-03-14T10:00:00Z'), new Date('2026-03-14T11:00:00Z'));
    expect(hit?.id).toBe('a');
  });
});
