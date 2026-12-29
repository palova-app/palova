import { prismaMock } from '../../../__mocks__/prisma';
import {
  issuePlatformFeeInvoice, renderPlatformFeeInvoicePdf, invoiceNumberLabel, isClosedMonth,
} from '../platformFeeInvoice.service';

const NOW = new Date('2026-12-05T10:00:00Z');

function mockTx() {
  (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prismaMock));
}

describe('factures des frais de réservation en ligne', () => {
  beforeEach(() => { jest.clearAllMocks(); mockTx(); });

  it('seuls les mois clos se facturent', async () => {
    expect(isClosedMonth('2026-11', NOW)).toBe(true);
    expect(isClosedMonth('2026-12', NOW)).toBe(false);
    await expect(issuePlatformFeeInvoice('club-1', '2026-12', NOW)).rejects.toThrow('MONTH_NOT_CLOSED');
  });

  it('idempotent : renvoie la facture déjà émise', async () => {
    const existing = { id: 'i1', number: 7 };
    prismaMock.platformFeeInvoice.findUnique.mockResolvedValue(existing as any);
    expect(await issuePlatformFeeInvoice('club-1', '2026-11', NOW)).toBe(existing);
    expect(prismaMock.platformFeeInvoice.create).not.toHaveBeenCalled();
  });

  it('rien à facturer → null', async () => {
    prismaMock.platformFeeInvoice.findUnique.mockResolvedValue(null);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { platformFeeCents: null }, _count: { _all: 0 } } as any);
    expect(await issuePlatformFeeInvoice('club-1', '2026-11', NOW)).toBeNull();
  });

  it('numérotation continue : max + 1, instantané du client figé', async () => {
    prismaMock.platformFeeInvoice.findUnique.mockResolvedValue(null);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { platformFeeCents: 50 }, _count: { _all: 3 } } as any);
    prismaMock.club.findUnique.mockResolvedValue({
      name: 'Arena', legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', address: '1 rue', postalCode: '75001', city: 'Paris',
    } as any);
    prismaMock.platformFeeInvoice.aggregate.mockResolvedValue({ _max: { number: 41 } } as any);
    (prismaMock.platformFeeInvoice.create as jest.Mock).mockImplementation(async ({ data }: any) => ({ id: 'new', ...data }));

    const inv: any = await issuePlatformFeeInvoice('club-1', '2026-11', NOW);
    expect(inv.number).toBe(42);
    expect(inv.totalCents).toBe(50);
    expect(inv.paymentCount).toBe(3);
    expect(inv.clientSnapshot).toMatchObject({ legalEntityName: 'Arena SAS', siret: '123' });
    // Les frais rendus au joueur ne se facturent pas.
    const where = (prismaMock.payment.aggregate as jest.Mock).mock.calls[0][0].where;
    expect(where).toMatchObject({ clubId: 'club-1', platformFeeRefunded: false });
  });

  it('rend un PDF', async () => {
    const pdf = await renderPlatformFeeInvoicePdf({
      number: 42, month: '2026-11', totalCents: 50, paymentCount: 3, issuedAt: new Date('2026-12-01T04:00:00Z'),
      clientSnapshot: { clubName: 'Arena', legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', address: '1 rue', postalCode: '75001', city: 'Paris' },
    });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(invoiceNumberLabel({ number: 42, issuedAt: new Date('2026-12-01T04:00:00Z') })).toBe('PAL-2026-00042');
  });
});
