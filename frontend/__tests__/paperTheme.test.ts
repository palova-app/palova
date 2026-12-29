import { makeTheme, contrastRatio } from '@/lib/theme/theme';
import { paperTheme, TV_BAND_STOPS, TV_BAND_STOPS_NIGHT } from '@/lib/tournament/tournamentTheme';

const modes = ['daylight', 'floodlit'] as const;

describe('paperTheme', () => {
  it.each(modes)('%s : aucune surface blanche, fond = surface (pas de carte)', (mode) => {
    const p = paperTheme(makeTheme(mode, {}));
    expect(p.surface).toBe(p.bg);
    expect(p.surface.toLowerCase()).not.toBe('#ffffff');
    expect(p.bg).toMatch(/^#[0-9a-f]{6}$/i);
    expect(p.surface2).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(modes)('%s : encre et encre atténuée ≥ 4,5:1 sur le PIRE arrêt du papier', (mode) => {
    const p = paperTheme(makeTheme(mode, {}));
    const stops = mode === 'floodlit' ? TV_BAND_STOPS_NIGHT : TV_BAND_STOPS;
    for (const stop of stops) {
      expect(contrastRatio(p.text, stop)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.textMute, stop)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('garde non-vacante : l’encre faible, elle, passe sous 4,5', () => {
    const p = paperTheme(makeTheme('daylight', {}));
    expect(contrastRatio(p.textFaint, TV_BAND_STOPS[2])).toBeLessThan(4.5);
  });

  it('ne touche ni l’accent du club ni le mode', () => {
    const th = makeTheme('daylight', { accent: '#be3e1e' });
    const p = paperTheme(th);
    expect(p.accent).toBe(th.accent);
    expect(p.mode).toBe('daylight');
  });
});
