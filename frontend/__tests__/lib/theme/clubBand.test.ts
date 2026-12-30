import { clubBand } from '@/lib/theme/clubBand';
import { CLUB_ACCENT_HEXES } from '@/lib/theme/clubAccents';
import { ACCENTS, blend, contrastRatio, makeTheme, relativeLuminance } from '@/lib/theme/theme';

const accents = [...Object.values(ACCENTS), ...CLUB_ACCENT_HEXES];

describe('clubBand', () => {
  it('jour : bandeau pâle, textes lisibles pour tous les accents', () => {
    for (const accent of accents) {
      const b = clubBand(makeTheme('daylight', { accent }));
      expect(relativeLuminance(b.band)).toBeGreaterThan(0.55);
      expect(contrastRatio(b.ink, b.band)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(blend(b.ink, b.band, 0.8), b.band)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('nuit : bandeau profond, texte blanc lisible pour tous les accents', () => {
    for (const accent of accents) {
      const b = clubBand(makeTheme('floodlit', { accent }));
      expect(b.ink).toBe('#ffffff');
      expect(contrastRatio(b.ink, b.band)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
