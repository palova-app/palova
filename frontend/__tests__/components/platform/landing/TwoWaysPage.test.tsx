import { render, screen, within } from '@testing-library/react';
import { TwoWaysPage } from '@/components/platform/landing/TwoWaysPage';
import { COMPARISON, INSTALL_GUIDE_URL, PUBLIC_REPO_URL, TWO_WAYS_QUESTIONS } from '@/lib/club/twoWays';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: new Proxy({}, { get: () => '' }), mode: 'daylight', toggle: jest.fn(), setMode: jest.fn() }),
}));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null }) }));
jest.mock('@/lib/api', () => ({ api: { sendContactMessage: jest.fn() } }));

it('deux cartes, chacune avec son geste, et la mention « nouvelle » visible', () => {
  render(<TwoWaysPage />);
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(within(screen.getByRole('article', { name: 'Avec nous' })).getByRole('link')).toHaveAttribute('href', '#pilote');
  const self = within(screen.getByRole('article', { name: 'Chez vous' }));
  expect(self.getByRole('link')).toHaveAttribute('href', INSTALL_GUIDE_URL);
  expect(self.getByText(/aucun club ne l'a encore installée/)).toBeInTheDocument();
});

it('la comparaison et les réponses se lisent sans cliquer', () => {
  render(<TwoWaysPage />);
  COMPARISON.forEach((r) => expect(screen.getByRole('heading', { name: r.label })).toBeInTheDocument());
  TWO_WAYS_QUESTIONS.forEach((q) => expect(screen.getByText(q.answer)).toBeInTheDocument());
});

it('aucun lien vers une page fermée', () => {
  const { container } = render(<TwoWaysPage />);
  const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!);
  expect(hrefs.filter((h) => !h.startsWith('#') && !h.startsWith('/pour-les-clubs') && !h.startsWith('mailto:') && !h.startsWith(PUBLIC_REPO_URL))).toEqual([]);
});
