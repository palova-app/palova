import { makeTheme, BACKGROUND_TINT_DEFS, ThemeMode } from '@/lib/theme/theme';
import { threadWash, washStep } from '@/lib/chat/chatTheme';

// Accents très différents, pour que la garde ne tienne pas à une seule teinte de club — le
// premier jet du lavis tombait précisément sur les accents CLAIRS (ambre, menthe).
const ACCENTS = ['#096aca', '#e8b04b', '#3fbf8f', '#be3e1e'];
const MODES: ThemeMode[] = ['daylight', 'floodlit'];

// Seuils MESURÉS (cf. `washStep`, qui n'est pas un contraste de lecture) : le lavis doit se
// distinguer du panneau qui l'entoure, et surtout de la bulle posée dessus.
const MIN_VS_PAGE = 1.06;
const MIN_VS_BUBBLE = 1.18;

describe('le fond du fil se distingue de son panneau ET de ses bulles', () => {
  for (const { key } of BACKGROUND_TINT_DEFS) {
    for (const mode of MODES) {
      for (const accent of ACCENTS) {
        it(`${key} · ${mode} · ${accent}`, () => {
          const th = makeTheme(mode, { accent, tint: key });
          const wash = threadWash(th);
          expect(washStep(wash, th.bg)).toBeGreaterThanOrEqual(MIN_VS_PAGE);
          expect(washStep(wash, th.surface)).toBeGreaterThanOrEqual(MIN_VS_BUBBLE);
        });
      }
    }
  }
});

// Gardes NON VACANTES : les deux seuls choix « évidents » échouent, chacun pour sa raison.
it('un lavis égal au fond de page ne passerait pas', () => {
  const th = makeTheme('floodlit', { accent: '#096aca', tint: 'sable' });
  expect(washStep(th.bg, th.bg)).toBeLessThan(MIN_VS_PAGE);
});

it('un lavis égal à la bulle ne passerait pas', () => {
  const th = makeTheme('daylight', { accent: '#096aca', tint: 'sable' });
  expect(washStep(th.surface, th.surface)).toBeLessThan(MIN_VS_BUBBLE);
});
