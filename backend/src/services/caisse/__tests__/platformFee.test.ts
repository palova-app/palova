import { platformFeeCents, onlineFeePerPlaceCents, clubAmountOfIntent, feeOfIntent } from '../platformFee';

describe('platformFee', () => {
  const saved = process.env.PLATFORM_FEE_ENABLED;
  afterEach(() => { process.env.PLATFORM_FEE_ENABLED = saved; });

  it('éteint par défaut : aucun frais', () => {
    delete process.env.PLATFORM_FEE_ENABLED;
    expect(platformFeeCents(4)).toBe(0);
    expect(onlineFeePerPlaceCents()).toBe(0);
  });

  it('allumé : 0,10 € par place', () => {
    process.env.PLATFORM_FEE_ENABLED = '1';
    expect(platformFeeCents(0)).toBe(0);
    expect(platformFeeCents(1)).toBe(10);
    expect(platformFeeCents(2)).toBe(20);
    expect(platformFeeCents(4)).toBe(40);
    expect(platformFeeCents(1.5)).toBe(0);
    expect(onlineFeePerPlaceCents()).toBe(10);
  });

  it('part du club = débité − frais en metadata', () => {
    expect(clubAmountOfIntent({ amount: 1010, amount_received: 1010, metadata: { platformFeeCents: '10' } })).toBe(1000);
    expect(clubAmountOfIntent({ amount: 1000, metadata: {} })).toBe(1000);
    expect(clubAmountOfIntent({ amount: 1000, amount_received: null, metadata: null })).toBe(1000);
    expect(feeOfIntent({ metadata: { platformFeeCents: 'x' } })).toBe(0);
  });
});
