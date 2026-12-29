import { prismaMock } from '../../../__mocks__/prisma';
import { platformFeeStatement } from '../platformFeeStatement.service';

describe('platformFeeStatement', () => {
  it('additionne les frais du mois, sans les frais rendus, avec la mention TVA', async () => {
    prismaMock.payment.findMany
      .mockResolvedValueOnce([
        { id: 'p1', createdAt: new Date('2026-11-10T10:00:00Z'), platformFeeCents: 40, receiptNo: 12, amount: '40.00' },
        { id: 'p2', createdAt: new Date('2026-11-05T10:00:00Z'), platformFeeCents: 10, receiptNo: 9, amount: '6.25', refundedAmount: '6.25' },
      ] as any)
      .mockResolvedValueOnce([
        { createdAt: new Date('2026-11-10T10:00:00Z'), platformFeeCents: 40 },
        { createdAt: new Date('2026-10-02T10:00:00Z'), platformFeeCents: 20 },
      ] as any);

    const s = await platformFeeStatement('club-1', '2026-11');

    expect(s.totalCents).toBe(50);
    expect(s.count).toBe(2);
    expect(s.lines[0]).toMatchObject({ paymentId: 'p1', feeCents: 40, clubAmount: '40.00', refunded: false });
    expect(s.lines[1]).toMatchObject({ paymentId: 'p2', refunded: true });
    expect(s.months).toEqual([{ month: '2026-11', totalCents: 40 }, { month: '2026-10', totalCents: 20 }]);
    expect(s.vatNotice).toBe('TVA non applicable, art. 293 B du CGI');
    const where = (prismaMock.payment.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where).toMatchObject({ clubId: 'club-1', platformFeeRefunded: false });
  });

  it('mois invalide → VALIDATION_ERROR', async () => {
    await expect(platformFeeStatement('club-1', '2026-13')).rejects.toThrow('VALIDATION_ERROR');
  });
});
