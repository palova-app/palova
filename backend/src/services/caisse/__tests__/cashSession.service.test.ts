import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { CashSessionService } from '../cashSession.service';

/**
 * La journée de caisse. ⚠️ Les deux invariants qui portent tout : seules les ESPÈCES se
 * comptent, et l'attendu est FIGÉ à la signature.
 */
describe('CashSessionService', () => {
  let service: CashSessionService;

  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
    service = new CashSessionService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.payment.findMany.mockResolvedValue([] as any);
    prismaMock.refund.findMany.mockResolvedValue([] as any);
    prismaMock.cashSession.findUnique.mockResolvedValue(null as any);
    prismaMock.cashSession.upsert.mockResolvedValue({} as any);
    prismaMock.cashSession.update.mockResolvedValue({} as any);
  });

  describe('getDay', () => {
    it('borne la journée au fuseau du CLUB, jamais en UTC', async () => {
      await service.getDay('club-1', '2026-09-13');
      const where = prismaMock.payment.findMany.mock.calls[0][0]!.where as any;
      // 13/09/2026 00:00 Europe/Paris = 12/09 22:00 UTC (UTC+2 en septembre). En UTC, une
      // clôture à 23 h 30 tomberait dans la journée du lendemain.
      expect((where.createdAt.gte as Date).toISOString()).toBe('2026-09-12T22:00:00.000Z');
      expect((where.createdAt.lt as Date).toISOString()).toBe('2026-09-13T22:00:00.000Z');
    });

    // ⚠️ LE test du module : la carte se rapproche par la BANQUE, pas par le tiroir. La
    // compter demanderait au caissier de vérifier de l'argent qu'il n'a jamais eu en main.
    it('ne compte QUE les espèces dans l’attendu', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ openingFloat: 50, closedAt: null } as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { amount: 30, method: 'CASH' },
        { amount: 200, method: 'CARD' },
        { amount: 25, method: 'PACK_CREDIT' },
      ] as any);
      const out = await service.getDay('club-1', '2026-09-13');
      expect(out.cashInCents).toBe(3000);
      expect(out.expectedCents).toBe(8000); // 50 € de fond + 30 € d'espèces
    });

    it('retranche les remboursements en espèces, et eux seuls', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ openingFloat: 50, closedAt: null } as any);
      prismaMock.payment.findMany.mockResolvedValue([{ amount: 30, method: 'CASH' }] as any);
      prismaMock.refund.findMany.mockResolvedValue([
        { amount: 10, method: 'CASH' },
        { amount: 40, method: 'CARD' },
      ] as any);
      const out = await service.getDay('club-1', '2026-09-13');
      expect(out.cashOutCents).toBe(1000);
      expect(out.expectedCents).toBe(7000);
    });

    // ⚠️ Une journée non ouverte n'est ni une erreur ni un blocage : la caisse tourne quand
    // même (fail-open), on affiche juste ce qui est passé dans le tiroir.
    it('une journée jamais ouverte se lit quand même', async () => {
      prismaMock.payment.findMany.mockResolvedValue([{ amount: 30, method: 'CASH' }] as any);
      const out = await service.getDay('club-1', '2026-09-13');
      expect(out.open).toBe(false);
      expect(out.closed).toBe(false);
      expect(out.openingFloatCents).toBe(0);
      expect(out.expectedCents).toBe(3000);
      expect(out.countedCents).toBeNull();
      expect(out.varianceCents).toBeNull();
    });

    // ⚠️ L'INVARIANT CENTRAL. Un remboursement saisi le lendemain sur un paiement de la veille
    // ne doit pas changer l'attendu d'une journée déjà signée — ni l'écart qui porte la
    // signature de quelqu'un.
    it('une journée CLOSE rend l’attendu FIGÉ, pas un recalcul', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({
        openingFloat: 50, expectedCash: 80, countedCash: 78,
        closedAt: new Date('2026-09-13T20:00:00Z'), note: 'Un billet manquant',
      } as any);
      // La base a bougé depuis la signature : un remboursement de 20 € est arrivé après coup.
      prismaMock.refund.findMany.mockResolvedValue([{ amount: 20, method: 'CASH' }] as any);
      const out = await service.getDay('club-1', '2026-09-13');
      expect(out.closed).toBe(true);
      expect(out.expectedCents).toBe(8000);   // figé, pas 6000
      expect(out.varianceCents).toBe(-200);   // l'écart signé reste le même
    });
  });

  describe('open', () => {
    it('enregistre le fond de caisse', async () => {
      await service.open('club-1', '2026-09-13', 5000, 'u1');
      const arg = prismaMock.cashSession.upsert.mock.calls[0][0] as any;
      expect(Number(arg.create.openingFloat)).toBe(50);
      expect(arg.create.openedByUserId).toBe('u1');
    });

    // Le fond de caisse se saisit souvent de mémoire : tant que rien n'est signé, le corriger
    // est légitime.
    it('corrige le fond tant que la journée n’est pas signée', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ openingFloat: 50, closedAt: null } as any);
      await service.open('club-1', '2026-09-13', 6000, 'u1');
      const arg = prismaMock.cashSession.upsert.mock.calls[0][0] as any;
      expect(Number(arg.update.openingFloat)).toBe(60);
    });

    it('refuse de rouvrir une journée signée par ce chemin', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ openingFloat: 50, closedAt: new Date() } as any);
      await expect(service.open('club-1', '2026-09-13', 6000, 'u1')).rejects.toThrow('CASH_SESSION_CLOSED');
    });

    it('refuse un fond négatif et une date illisible', async () => {
      await expect(service.open('club-1', '2026-09-13', -1, 'u1')).rejects.toThrow('VALIDATION_ERROR');
      await expect(service.open('club-1', '13/09/2026', 100, 'u1')).rejects.toThrow('VALIDATION_ERROR');
    });
  });

  describe('close', () => {
    beforeEach(() => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ id: 's1', openingFloat: 50, closedAt: null } as any);
      prismaMock.payment.findMany.mockResolvedValue([{ amount: 30, method: 'CASH' }] as any);
    });

    it('fige l’attendu et enregistre le comptage', async () => {
      await service.close('club-1', '2026-09-13', 7800, 'Un billet manquant', 'u2');
      const arg = prismaMock.cashSession.update.mock.calls[0][0] as any;
      expect(Number(arg.data.expectedCash)).toBe(80);
      expect(Number(arg.data.countedCash)).toBe(78);
      expect(arg.data.closedByUserId).toBe('u2');
      expect(arg.data.closedAt).toBeInstanceOf(Date);
    });

    // ⚠️ Un comptoir a des écarts. Refuser la signature ferait inventer un chiffre au
    // caissier — exactement ce qu'un contrôle de caisse cherche à empêcher.
    it('un écart ne bloque JAMAIS la clôture', async () => {
      await expect(service.close('club-1', '2026-09-13', 100, null, 'u2')).resolves.toBeDefined();
      await expect(service.close('club-1', '2026-09-13', 900000, null, 'u2')).resolves.toBeDefined();
    });

    it('refuse de clore une journée jamais ouverte, ou déjà signée', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue(null as any);
      await expect(service.close('club-1', '2026-09-13', 100, null, 'u2')).rejects.toThrow('CASH_SESSION_NOT_OPEN');
      prismaMock.cashSession.findUnique.mockResolvedValue({ id: 's1', openingFloat: 50, closedAt: new Date() } as any);
      await expect(service.close('club-1', '2026-09-13', 100, null, 'u2')).rejects.toThrow('CASH_SESSION_CLOSED');
    });
  });

  describe('reopen', () => {
    // ⚠️ L'attendu figé est EFFACÉ : la journée redevient vivante, donc son attendu redevient
    // calculé. Le garder afficherait le chiffre d'une signature qui n'existe plus.
    it('efface la signature ET l’attendu figé', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ id: 's1', openingFloat: 50, closedAt: new Date() } as any);
      await service.reopen('club-1', '2026-09-13');
      const arg = prismaMock.cashSession.update.mock.calls[0][0] as any;
      expect(arg.data.closedAt).toBeNull();
      expect(arg.data.expectedCash).toBeNull();
      expect(arg.data.countedCash).toBeNull();
    });

    it('refuse une journée qui n’est pas close', async () => {
      prismaMock.cashSession.findUnique.mockResolvedValue({ id: 's1', openingFloat: 50, closedAt: null } as any);
      await expect(service.reopen('club-1', '2026-09-13')).rejects.toThrow('CASH_SESSION_NOT_CLOSED');
    });
  });

  describe('listClosed', () => {
    it('rend l’écart de chaque journée signée', async () => {
      prismaMock.cashSession.findMany.mockResolvedValue([
        {
          businessDate: '2026-09-12', openingFloat: 50, expectedCash: 80, countedCash: 78,
          note: null, closedAt: new Date('2026-09-12T20:00:00Z'), closedByUserId: 'u2',
        },
      ] as any);
      const out = await service.listClosed('club-1', '2026-09-01', '2026-09-30');
      expect(out[0].varianceCents).toBe(-200);
      expect(out[0].expectedCents).toBe(8000);
    });

    it('ne remplace pas les montants anciens absents par zéro', async () => {
      prismaMock.cashSession.findMany.mockResolvedValue([{
        businessDate: '2026-09-12', openingFloat: 50, expectedCash: null, countedCash: null,
        note: null, closedAt: new Date('2026-09-12T20:00:00Z'), closedByUserId: null,
      }] as any);
      const [day] = await service.listClosed('club-1', '2026-09-01', '2026-09-30');
      expect(day.expectedCents).toBeNull();
      expect(day.countedCents).toBeNull();
      expect(day.varianceCents).toBeNull();
    });

    it('refuse des bornes illisibles', async () => {
      await expect(service.listClosed('club-1', 'hier', '2026-09-30')).rejects.toThrow('VALIDATION_ERROR');
    });
  });
});
