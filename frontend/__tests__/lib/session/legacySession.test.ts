import { legacyUpgrade } from '@/lib/session/legacySession';

describe("legacyUpgrade (bascule de l'ancien cookie token)", () => {
  it('rien à faire sans ancien token', async () => {
    const check = jest.fn();
    expect(await legacyUpgrade(null, check)).toEqual({ action: 'none' });
    expect(check).not.toHaveBeenCalled();
  });
  it('ancien token valide : il devient la session', async () => {
    const check = jest.fn().mockResolvedValue(true);
    expect(await legacyUpgrade('old', check)).toEqual({ action: 'promote', token: 'old' });
    expect(check).toHaveBeenCalledWith('old');
  });
  it("ancien token mort : on l'efface seulement", async () => {
    expect(await legacyUpgrade('old', jest.fn().mockResolvedValue(false))).toEqual({ action: 'drop' });
  });
  it('backend injoignable : on ne touche à rien (on réessaiera à la page suivante)', async () => {
    expect(await legacyUpgrade('old', jest.fn().mockRejectedValue(new Error('down')))).toEqual({ action: 'none' });
  });
});
