import { render, screen } from '@testing-library/react';
import { TopicPage } from '@/components/platform/landing/TopicPage';
import { TOPIC_PAGES, topicPath } from '@/lib/club/topicPages';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: new Proxy({}, { get: () => '' }), mode: 'daylight', toggle: jest.fn(), setMode: jest.fn() }),
}));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null }) }));
jest.mock('@/lib/api', () => ({ api: { sendContactMessage: jest.fn() } }));

beforeAll(() => {
  (global as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never;
});

describe.each(TOPIC_PAGES)('page par besoin $slug', (topic) => {
  it('un seul titre principal, les réponses en clair et les deux gestes', () => {
    render(<TopicPage topic={topic} />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([topic.title]);
    topic.questions.forEach((q) => expect(screen.getByText(q.answer)).toBeInTheDocument());
    expect(screen.getByText(/Version bêta/)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: /ouvrir mon club/i })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: /démo/i })).toBeInTheDocument();
  });

  it('mène aux trois autres pages, et à aucune page fermée', () => {
    const { container } = render(<TopicPage topic={topic} />);
    const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!);
    const others = TOPIC_PAGES.filter((t) => t.slug !== topic.slug).map((t) => topicPath(t.slug));
    expect(hrefs).toEqual(expect.arrayContaining(others));
    expect(hrefs).not.toContain(topicPath(topic.slug));
    const closed = hrefs.filter((h) => !h.startsWith('#') && !h.startsWith('/pour-les-clubs') && !h.startsWith('mailto:'));
    expect(closed).toEqual([]);
  });
});
