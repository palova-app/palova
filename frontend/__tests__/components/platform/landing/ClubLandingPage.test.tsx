import { render, screen, fireEvent } from '@testing-library/react';
import { ClubLandingPage } from '@/components/platform/landing/ClubLandingPage';
import { TOPIC_PAGES, topicPath } from '@/lib/club/topicPages';
import { TWO_WAYS_PATH } from '@/lib/club/twoWays';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: new Proxy({}, { get: () => '' }), mode: 'daylight', toggle: jest.fn(), setMode: jest.fn() }),
}));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null }) }));
jest.mock('@/lib/api', () => ({ api: { sendContactMessage: jest.fn() } }));

beforeAll(() => {
  (global as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never;
});

describe('La page vitrine', () => {
  it('le logiciel complet, puis les neuf sections, dans l’ordre', () => {
    render(<ClubLandingPage />);
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles.slice(0, 10)).toEqual([
      'Tout ce que Palova gère pour vous',
      'La partie trouve son quatrième', 'Le tournoi tient sur un seul écran', 'Un niveau qui se gagne sur le terrain',
      'Minuit, et pas une seconde de plus', 'Un fil par partie, un groupe par tournoi', 'Chaque joueur a sa fiche',
      'Votre site, à votre enseigne', 'Payé avant de jouer', 'Le comptoir, tenu',
    ]);
  });

  it('le tennis est nommé sous le hero', () => {
    render(<ClubLandingPage />);
    expect(screen.getByRole('region', { name: 'Sports' }).textContent).toMatch(/tennis/i);
  });

  // ⚠️ La page est ouverte à tous en prod, le reste non : un lien vers une page fermée mènerait
  // le visiteur de LinkedIn à la page « sur invitation ».
  it('aucun lien vers une page fermée', () => {
    const { container } = render(<ClubLandingPage />);
    const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!);
    const closed = hrefs.filter((h) => !h.startsWith('#') && ![TWO_WAYS_PATH, `http://localhost${TWO_WAYS_PATH}`, '/tarifs', '/contact', ...TOPIC_PAGES.map((t) => topicPath(t.slug))].includes(h) && !h.startsWith('mailto:'));
    expect(closed).toEqual([]);
  });

  // 2026-08-24, confirmé le 2026-09-23 : ni ADOC/Ten'Up, ni mention personnelle du fondateur.
  it('ne mentionne ni ADOC/Ten\'Up ni le fondateur par son nom', () => {
    const { container } = render(<ClubLandingPage />);
    expect(container.textContent).not.toMatch(/ADOC|Ten.Up/i);
    expect(container.textContent).not.toMatch(/\bemil\b|mot du fondateur/i);
  });

  it('club autonome : invite à dire son matériel, sans promettre une fonction livrée', () => {
    render(<ClubLandingPage />);
    expect(screen.getByRole('heading', { name: /nous nous adaptons/ })).toBeInTheDocument();
    expect(screen.getByText(/pas encore en service/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dire ce que j\'utilise' })).toHaveAttribute('href', '#pilote');
  });

  it('les deux façons d’utiliser Palova : accessibles dès le menu et le haut de page', () => {
    render(<ClubLandingPage />);
    expect(screen.getByRole('link', { name: 'Avec nous ou chez vous' })).toHaveAttribute('href', TWO_WAYS_PATH);
    expect(screen.getByRole('link', { name: 'Code ouvert' })).toHaveAttribute('href', TWO_WAYS_PATH);
  });

  it('annonce la version bêta dès le haut de page', () => {
    render(<ClubLandingPage />);
    expect(screen.getByText('Version bêta : nous cherchons 2 ou 3 clubs pilotes.')).toBeInTheDocument();
  });

  it('les deux gestes sont là', () => {
    render(<ClubLandingPage />);
    expect(screen.getByRole('form', { name: /ouvrir mon club/i })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: /démo/i })).toBeInTheDocument();
  });

  it('la FAQ se déplie au clic', () => {
    render(<ClubLandingPage />);
    expect(screen.queryByText(/ne passe pas par Palova/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /argent de mes réservations/i }));
    expect(screen.getByText(/ne passe pas par Palova/)).toBeInTheDocument();
  });
});
