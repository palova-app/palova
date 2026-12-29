import { render, screen } from '@testing-library/react';
import { Footer } from '@/components/layout/Footer';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }) }) }));
jest.mock('next/navigation', () => ({ usePathname: () => '/' }));

let clubCtx: { slug: string | null; club: { name: string; showPlatformLinks?: boolean; hasOffersPage?: boolean } | null } = { slug: null, club: null };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

afterEach(() => { clubCtx = { slug: null, club: null }; });

it('hôte club : plus de lien FAQ, Aide reste', () => {
  clubCtx = { slug: 'padel-arena-paris', club: { name: 'Padel Arena Paris' } };
  render(<Footer />);
  expect(screen.queryByRole('link', { name: 'FAQ' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Aide' })).toBeInTheDocument();
});

it('hôte plateforme : garde le lien FAQ', () => {
  render(<Footer />);
  expect(screen.getByRole('link', { name: 'FAQ' })).toBeInTheDocument();
});

it('hôte plateforme : garde « Pour les clubs », avant Tarifs', () => {
  render(<Footer />);
  const labels = screen.getAllByRole('link').map((a) => a.textContent);
  const clubsIdx = labels.indexOf('Pour les clubs');
  const tarifsIdx = labels.indexOf('Tarifs');
  expect(clubsIdx).toBeGreaterThan(-1);
  expect(clubsIdx).toBeLessThan(tarifsIdx);
});

describe('club de démonstration', () => {
  // Une démo doit se lire comme le site du club : aucun lien ne doit ramener à l'éditeur,
  // d'autant qu'en production `palova.fr` est derrière le mur d'invitation.
  it('ne renvoie jamais vers la plateforme, mais garde les pages légales du club', () => {
    clubCtx = { slug: 'demo', club: { name: 'Padel Club Démo' } };
    render(<Footer />);
    expect(screen.queryByRole('link', { name: 'Propulsé par Palova' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'CGU Palova' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CGV' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mentions légales' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Confidentialité' })).toBeInTheDocument();
    expect(screen.getByText('Padel Club Démo')).toBeInTheDocument();
  });

  it('vaut aussi pour une démonstration préparée par prospect', () => {
    clubCtx = { slug: 'demo-padel-du-lac', club: { name: 'Padel du Lac' } };
    render(<Footer />);
    expect(screen.queryByRole('link', { name: 'Propulsé par Palova' })).not.toBeInTheDocument();
  });

  it('un vrai club garde les deux liens vers Palova', () => {
    clubCtx = { slug: 'padel-arena-paris', club: { name: 'Padel Arena Paris' } };
    render(<Footer />);
    expect(screen.getByRole('link', { name: 'Propulsé par Palova' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CGU Palova' })).toBeInTheDocument();
  });
});

describe('mur « Palova sur votre site » ferme', () => {
  it('retire la signature « Propulse par Palova », garde le nom du club', () => {
    clubCtx = { slug: 'paris', club: { name: 'Padel Paris', showPlatformLinks: false } };
    render(<Footer />);
    expect(screen.queryByRole('link', { name: 'Propuls\u00e9 par Palova' })).not.toBeInTheDocument();
    expect(screen.getByText('Padel Paris')).toBeInTheDocument();
  });

  // ⚠️ Ecart VOULU avec `isDemoClub`, qui retire les deux. Les CGU Palova ne sont pas un lien
  // marketing : ce sont les conditions que le joueur a acceptees a son inscription, et sur un
  // hote mono-club c'est le seul endroit ou il peut les relire.
  it('garde « CGU Palova » et les pages legales du club', () => {
    clubCtx = { slug: 'paris', club: { name: 'Padel Paris', showPlatformLinks: false } };
    render(<Footer />);
    expect(screen.getByRole('link', { name: 'CGU Palova' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CGV' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mentions l\u00e9gales' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Confidentialit\u00e9' })).toBeInTheDocument();
  });
});

it('« Nos offres » disparaît quand le club n’a rien à y montrer, reste sinon', () => {
  clubCtx = { slug: 'padel-arena-paris', club: { name: 'Padel Arena Paris', hasOffersPage: false } };
  const { unmount } = render(<Footer />);
  expect(screen.queryByRole('link', { name: 'Nos offres' })).not.toBeInTheDocument();
  unmount();
  clubCtx = { slug: 'padel-arena-paris', club: { name: 'Padel Arena Paris', hasOffersPage: true } };
  render(<Footer />);
  expect(screen.getByRole('link', { name: 'Nos offres' })).toBeInTheDocument();
});
