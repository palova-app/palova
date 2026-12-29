import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { InsightsService } from '../insights/insights.service';
import { COLLECTED_STATUSES } from '../caisse/accounting.service';

describe('InsightsService.revenue', () => {
  const now = new Date('2026-09-13T12:00:00Z');
  const JOUR = 86_400_000;

  beforeEach(() => {
    prismaMock.club.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Paris', offPeakHours: null } as never);
    prismaMock.payment.findMany.mockResolvedValue([] as never);
    prismaMock.refund.findMany.mockResolvedValue([] as never);
    prismaMock.reservation.findMany.mockResolvedValue([] as never);
    prismaMock.subscription.findMany.mockResolvedValue([] as never);
  });

  /**
   * ⚠️ Le PRÉPAYÉ n'est pas un euro qui rentre : il est entré à la VENTE du carnet, de
   * l'abonnement ou de la recharge du porte-monnaie. Le compter ici doublerait le chiffre
   * d'affaires du club. C'est `isMoney` (accounting.service) qui en décide, et lui seul.
   */
  it('ecarte les consommations de prepaye', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 25, method: 'CASH',         createdAt: new Date('2026-09-01T10:00:00Z') },
      { amount: 25, method: 'SUBSCRIPTION', createdAt: new Date('2026-09-01T10:00:00Z') },
      { amount: 25, method: 'PACK_CREDIT',  createdAt: new Date('2026-09-01T10:00:00Z') },
      { amount: 25, method: 'WALLET',       createdAt: new Date('2026-09-01T10:00:00Z') },
      { amount: 25, method: 'MEMBER',       createdAt: new Date('2026-09-01T10:00:00Z') },
    ] as never);
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.byMonth.find((m) => m.key === '2026-09')!.cents).toBe(2500);
  });

  it('retranche les remboursements de leur propre mois', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 100, method: 'CASH', createdAt: new Date('2026-08-10T10:00:00Z') },
    ] as never);
    prismaMock.refund.findMany.mockResolvedValue([
      { amount: 30, method: 'CASH', createdAt: new Date('2026-09-02T10:00:00Z') },
    ] as never);
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.byMonth.find((m) => m.key === '2026-08')!.cents).toBe(10_000);
    expect(out.byMonth.find((m) => m.key === '2026-09')!.cents).toBe(-3000);
  });

  /**
   * ⚠️ **MÊME `where` que `AccountingService.monthlySummary`** : les deux écrans annoncent le
   * même argent au même club, à un clic d'écart. Ce test est tombé le jour où la compta a posé
   * `COLLECTED_STATUSES` — il a fait exactement son travail. Le filtre est donc IMPORTÉ des
   * deux côtés, jamais recopié : une liste de statuts écrite ici dériverait en silence.
   */
  it('interroge les paiements comme la comptabilite', async () => {
    await new InsightsService().revenue('club-1', now);
    const where = (prismaMock.payment.findMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(Object.keys(where).sort()).toEqual(['clubId', 'createdAt', 'status']);
    expect(where.status).toEqual({ in: [...COLLECTED_STATUSES] });
  });

  /**
   * ⚠️ La valeur de la ligne de repère du graphe EST celle de la tuile « Par mois ». Deux
   * moyennes du même objet à 300 px d'écart se lisent comme une contradiction : elle est donc
   * rendue par le SERVEUR, jamais recalculée côté client.
   */
  it('la moyenne est celle des mois rendus', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 100, method: 'CASH', createdAt: new Date('2026-08-01T10:00:00Z') },
      { amount: 200, method: 'CASH', createdAt: new Date('2026-09-01T10:00:00Z') },
    ] as never);
    const out = await new InsightsService().revenue('club-1', now);
    const total = out.byMonth.reduce((s, m) => s + m.cents, 0);
    expect(out.averageCents).toBe(Math.round(total / out.byMonth.length));
    expect(out.averageCents).toBe(2500); // 30 000 centimes sur 12 mois
  });

  // ⚠️ Fenêtre CONTIGUË : douze barres, les vides à zéro, jamais sautées.
  it('rend 12 mois contigus', async () => {
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.byMonth).toHaveLength(12);
    expect(out.byMonth[0].key).toBe('2025-10');
    expect(out.byMonth[11].key).toBe('2026-09');
    expect(out.byMonth.every((m) => m.cents === 0)).toBe(true);
  });

  it('repartit l ardoise par age de la reservation', async () => {
    const resa = (jours: number, paye: number) => ({
      totalPrice: 25, priceSet: true, type: 'COURT',
      startTime: new Date(now.getTime() - jours * JOUR),
      endTime: new Date(now.getTime() - jours * JOUR + 5_400_000),
      resource: { price: 25, offPeakPrice: null },
      payments: paye > 0 ? [{ amount: paye, refundedAmount: 0 }] : [],
    });
    prismaMock.reservation.findMany.mockResolvedValue([
      resa(5, 0), resa(50, 0), resa(100, 0), resa(10, 25),
    ] as never);
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.outstanding).toEqual({
      under30Cents: 2500, under90Cents: 2500, over90Cents: 2500, totalCents: 7500,
    });
  });

  // ⚠️ Le dû passe par `dueCentsFor` : `priceSet` y est le seul juge du repli tarif, sans quoi
  // un créneau OFFERT (0 € décidé) se refacturerait tout seul à la lecture.
  it('un creneau offert ne cree aucune ardoise', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([{
      totalPrice: 0, priceSet: true, type: 'COURT',
      startTime: new Date(now.getTime() - 5 * JOUR),
      endTime: new Date(now.getTime() - 5 * JOUR + 5_400_000),
      resource: { price: 25, offPeakPrice: null },
      payments: [],
    }] as never);
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.outstanding.totalCents).toBe(0);
  });

  it('rend le poids mensuel des abonnements depuis le module partage', async () => {
    prismaMock.subscription.findMany.mockResolvedValue([
      { userId: 'u1', status: 'ACTIVE', expiresAt: new Date('2027-01-01'), periodPriceSnapshot: 360, periodMonths: 12 },
    ] as never);
    const out = await new InsightsService().revenue('club-1', now);
    expect(out.subscriptionMonthlyCents).toBe(3000);
  });
});
