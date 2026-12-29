import { cashUiFlags } from '../cashUi';
const saved = process.env.PALOVA_CASH_UI;
afterEach(() => { if (saved === undefined) delete process.env.PALOVA_CASH_UI; else process.env.PALOVA_CASH_UI = saved; });
it('désactive les trois interfaces par défaut et pour une configuration illisible', () => {
  for (const config of ['', '{}', 'null', 'bad']) {
    process.env.PALOVA_CASH_UI = config;
    expect(cashUiFlags('c1')).toEqual({ common: false, sales: false, day: false });
  }
});
it('active séparément chaque présentation uniquement pour le club demandé', () => {
  for (const key of ['common', 'sales', 'day']) {
    process.env.PALOVA_CASH_UI = JSON.stringify({ c1: { [key]: true }, c2: { common: 'true' } });
    expect(cashUiFlags('c1')).toEqual({ common: false, sales: false, day: false, [key]: true });
    expect(cashUiFlags('c2')).toEqual({ common: false, sales: false, day: false });
    expect(cashUiFlags('c3')).toEqual({ common: false, sales: false, day: false });
  }
});
