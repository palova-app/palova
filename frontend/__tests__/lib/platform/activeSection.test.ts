import { activeSection } from '@/lib/platform/activeSection';

const view = (scrollY: number, pageHeight = 2000) => ({ height: 800, scrollY, pageHeight });

it('en haut de page : la première section', () => {
  expect(activeSection([450, 1000, 1500], view(0))).toBe(0);
});

it('une section s’allume quand elle passe le milieu de l’écran, et s’éteint en remontant', () => {
  expect(activeSection([-300, 390, 900], view(600))).toBe(1);
  expect(activeSection([-280, 410, 920], view(580))).toBe(0);
});

it('en bas de page : la dernière section, même si elle reste sous le milieu', () => {
  expect(activeSection([-900, -200, 500], view(1200))).toBe(2);
});

it('page qui tient dans l’écran : la première section', () => {
  expect(activeSection([100, 900, 1000], view(0, 800))).toBe(0);
});
