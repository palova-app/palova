import { render, screen, cleanup } from '@testing-library/react';
import { Footer } from '@/components/layout/Footer';
import { CONSENT_EVENT } from '@/lib/consent';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }) }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null }) }));
const mockPath = { current: '/' };
jest.mock('next/navigation', () => ({ usePathname: () => mockPath.current }));

const OLD = process.env.NEXT_PUBLIC_GA_ID;
afterEach(() => {
  cleanup();
  mockPath.current = '/';
  if (OLD === undefined) delete process.env.NEXT_PUBLIC_GA_ID;
  else process.env.NEXT_PUBLIC_GA_ID = OLD;
});

test('avec un ID GA : le bouton « Gérer les cookies » émet l\'événement de réouverture', () => {
  process.env.NEXT_PUBLIC_GA_ID = 'G-TEST';
  const spy = jest.fn();
  window.addEventListener(CONSENT_EVENT, spy);
  render(<Footer />);
  const btn = screen.getByRole('button', { name: /gérer les cookies/i });
  btn.click();
  expect(spy).toHaveBeenCalled();
  window.removeEventListener(CONSENT_EVENT, spy);
});

test('sans ID GA : pas de bouton « Gérer les cookies »', () => {
  delete process.env.NEXT_PUBLIC_GA_ID;
  render(<Footer />);
  expect(screen.queryByRole('button', { name: /gérer les cookies/i })).toBeNull();
});

test('sur /me/refereeing/[id] (table de marque J/A) : pas de footer', () => {
  mockPath.current = '/me/refereeing/abc123';
  const { container } = render(<Footer />);
  expect(container.querySelector('footer')).toBeNull();
});

test('sur /admin/tournaments/[id]/table (table de marque staff) : pas de footer', () => {
  mockPath.current = '/admin/tournaments/xyz/table';
  const { container } = render(<Footer />);
  expect(container.querySelector('footer')).toBeNull();
});

test('sur /me/refereeing (liste, pas la console plein écran) : le footer reste affiché', () => {
  mockPath.current = '/me/refereeing';
  const { container } = render(<Footer />);
  expect(container.querySelector('footer')).not.toBeNull();
});
