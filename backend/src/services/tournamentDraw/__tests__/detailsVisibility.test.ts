import {
  drawVisible, myDrawVisible, pairsVisible, resolveDrawVisibility, resolvePairsVisibility,
} from '../detailsVisibility';

const start = new Date('2026-10-10T09:00:00Z');
const before = new Date('2026-10-09T12:00:00Z');
const after = new Date('2026-10-10T09:30:00Z');

describe('detailsVisibility', () => {
  it('null ou clé inconnue = le comportement d’avant (paires OPEN, tableau DAY_OF)', () => {
    expect(resolvePairsVisibility(null)).toBe('OPEN');
    expect(resolveDrawVisibility(null)).toBe('DAY_OF');
    expect(resolvePairsVisibility('NIMPORTE')).toBe('OPEN');
    expect(resolveDrawVisibility('NEVER')).toBe('NEVER');
  });

  describe('paires', () => {
    const s = { startTime: start };
    it('OPEN : toujours visibles', () => {
      expect(pairsVisible({ ...s, pairsVisibility: null, drawStatus: 'NONE' }, before)).toBe(true);
    });
    it('DAY_OF : cachées avant, ouvertes au lancement OU à l’heure de début', () => {
      expect(pairsVisible({ ...s, pairsVisibility: 'DAY_OF', drawStatus: 'COMPOSING' }, before)).toBe(false);
      expect(pairsVisible({ ...s, pairsVisibility: 'DAY_OF', drawStatus: 'RUNNING' }, before)).toBe(true);
      // Épreuve gérée hors du tableau Palova : l'heure suffit, sinon la liste ne s'ouvre jamais.
      expect(pairsVisible({ ...s, pairsVisibility: 'DAY_OF', drawStatus: 'NONE' }, after)).toBe(true);
    });
    it.each(['NEVER', 'MANUAL'])('%s : cachées, même tournoi lancé et commencé', (v) => {
      expect(pairsVisible({ ...s, pairsVisibility: v, drawStatus: 'COMPLETED' }, after)).toBe(false);
    });
  });

  describe('tableau', () => {
    it('jamais tiré : invisible dans tous les modes', () => {
      for (const v of ['OPEN', 'DAY_OF', 'MANUAL', 'NEVER']) expect(drawVisible({ drawVisibility: v, drawStatus: 'NONE' })).toBe(false);
    });
    it('tiré pas lancé : visible en OPEN seulement', () => {
      expect(drawVisible({ drawVisibility: 'OPEN', drawStatus: 'COMPOSING' })).toBe(true);
      expect(drawVisible({ drawVisibility: null, drawStatus: 'COMPOSING' })).toBe(false);
      expect(drawVisible({ drawVisibility: 'NEVER', drawStatus: 'COMPOSING' })).toBe(false);
    });
    it('lancé : visible en OPEN et DAY_OF, jamais en NEVER', () => {
      expect(drawVisible({ drawVisibility: 'OPEN', drawStatus: 'RUNNING' })).toBe(true);
      expect(drawVisible({ drawVisibility: 'DAY_OF', drawStatus: 'COMPLETED' })).toBe(true);
      expect(drawVisible({ drawVisibility: 'NEVER', drawStatus: 'RUNNING' })).toBe(false);
    });
  });

  it('MANUAL : ni le tirage ni le lancement n’ouvrent le tableau, mais chacun garde son match', () => {
    expect(drawVisible({ drawVisibility: 'MANUAL', drawStatus: 'COMPOSING' })).toBe(false);
    expect(drawVisible({ drawVisibility: 'MANUAL', drawStatus: 'RUNNING' })).toBe(false);
    expect(myDrawVisible({ drawVisibility: 'MANUAL', drawStatus: 'RUNNING' })).toBe(true);
  });

  it('« mon match » : toujours servi une fois lancé, même tableau jamais public', () => {
    expect(myDrawVisible({ drawVisibility: 'NEVER', drawStatus: 'RUNNING' })).toBe(true);
    expect(myDrawVisible({ drawVisibility: 'NEVER', drawStatus: 'COMPOSING' })).toBe(false);
    expect(myDrawVisible({ drawVisibility: 'OPEN', drawStatus: 'COMPOSING' })).toBe(true);
    expect(myDrawVisible({ drawVisibility: 'DAY_OF', drawStatus: 'COMPOSING' })).toBe(false);
  });
});
