import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { TvSponsorRail, TvSponsorTicker } from '@/components/tournament/DrawTvSponsors';
import type { Sponsor } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  api: { getClubSponsors: jest.fn() },
  assetUrl: (u: string | null) => u,
}));

const sponsor = (id: string, name: string, pinned = false): Sponsor => ({
  id, name, logoUrl: `/uploads/${id}.png`, linkUrl: null,
  offerText: null, offerCode: null, offerUntil: null,
  pinned, sortOrder: 0, isActive: true, createdAt: '2026-01-01T00:00:00.000Z',
});

const mount = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

/**
 * jsdom ne mesure rien (toutes les largeurs valent 0). On simule la télé : une zone de
 * défilement de `zone` px, et une copie de la liste qui fait `perLogo` px par logo.
 */
function stubWidths(zone: number, perLogo: number) {
  return jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('tvs-group')) return this.querySelectorAll('img').length * perLogo;
      if (this.querySelector(':scope > .tvs-rail')) return zone;
      return 0;
    });
}

describe('TvSponsorTicker', () => {
  afterEach(() => jest.restoreAllMocks());

  it('pose les logos FIXES quand ils tiennent — pas de papier peint « A B A B »', () => {
    stubWidths(1500, 200);
    const { container } = mount(<TvSponsorTicker sponsors={[sponsor('a', 'Alpha'), sponsor('b', 'Beta')]} />);
    expect(container.querySelectorAll('.tvs-group')).toHaveLength(1);
    expect(container.querySelectorAll('img')).toHaveLength(2);
    expect(container.querySelector('.tvs-rail')).toHaveAttribute('data-scrolling', 'false');
  });

  it('défile, répété jusqu’à couvrir la largeur, quand ils ne tiennent PAS', () => {
    // Zone 1500 px, une copie de 8 logos = 1600 px ⇒ 1 copie par moitié, 2 au total. Avec
    // une seule copie, le bandeau se viderait par la gauche puis réapparaîtrait d'un coup.
    stubWidths(1500, 200);
    const eight = Array.from({ length: 8 }, (_, i) => sponsor(`s${i}`, `S${i}`));
    const { container } = mount(<TvSponsorTicker sponsors={eight} />);
    expect(container.querySelector('.tvs-rail')).toHaveAttribute('data-scrolling', 'true');
    expect(container.querySelectorAll('.tvs-group').length).toBeGreaterThanOrEqual(2);
  });

  it('n’annonce chaque partenaire qu’UNE fois au lecteur d’écran, même répété', () => {
    // ⚠️ Requête par RÔLE, pas par `alt` : seules les requêtes par rôle lisent l'arbre
    // d'accessibilité, donc seules elles prouvent que l'`aria-hidden` des copies sert.
    stubWidths(1500, 200);
    const eight = Array.from({ length: 8 }, (_, i) => sponsor(`s${i}`, `S${i}`));
    const { container } = mount(<TvSponsorTicker sponsors={eight} />);
    expect(container.querySelectorAll('img[alt="S0"]').length).toBeGreaterThan(1);
    expect(screen.getAllByRole('img', { name: 'S0' })).toHaveLength(1);
  });

  it('ne rend rien sans partenaire — pas de bande vide en bas de l’écran', () => {
    const { container } = mount(<TvSponsorTicker sponsors={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('allonge la boucle quand il y a plus de logos (vitesse constante)', () => {
    // À durée fixe, huit partenaires fileraient et trente ramperaient.
    stubWidths(1500, 200);
    const dur = (n: number) => {
      const list = Array.from({ length: n }, (_, i) => sponsor(`s${n}-${i}`, `S${n}-${i}`));
      const el = mount(<TvSponsorTicker sponsors={list} />).container.querySelector('.tvs-rail') as HTMLElement;
      return Number(el.style.getPropertyValue('--tvs-dur').replace('s', ''));
    };
    expect(dur(30)).toBeGreaterThan(dur(8));
  });

  it('`prefers-reduced-motion` coupe le mouvement, jamais un partenaire', () => {
    stubWidths(1500, 200);
    const original = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      const eight = Array.from({ length: 8 }, (_, i) => sponsor(`s${i}`, `S${i}`));
      const { container } = mount(<TvSponsorTicker sponsors={eight} />);
      expect(container.querySelector('.tvs-rail')).toHaveAttribute('data-scrolling', 'false');
      expect(container.querySelectorAll('img')).toHaveLength(8);
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('TvSponsorRail', () => {
  it('porte le QR et les partenaires à la une', () => {
    mount(<TvSponsorRail sponsors={[sponsor('a', 'Alpha', true)]} shareUrl="https://demo.palova.fr/tournois/t1" />);
    expect(screen.getByRole('img', { name: 'Page du tournoi' })).toBeInTheDocument();
    expect(screen.getByAltText('Alpha')).toBeInTheDocument();
    expect(screen.getByText(/Suivez le tournoi/i)).toBeInTheDocument();
  });

  it('garde le QR même sans aucun partenaire', () => {
    // Le QR est l'intérêt principal de la colonne : il ne dépend pas des partenaires.
    mount(<TvSponsorRail sponsors={[]} shareUrl="https://demo.palova.fr/tournois/t1" />);
    expect(screen.getByRole('img', { name: 'Page du tournoi' })).toBeInTheDocument();
    expect(screen.queryByText(/Nos partenaires/i)).not.toBeInTheDocument();
  });

  it('ne rend rien quand il n’y a ni QR ni partenaire', () => {
    const { container } = mount(<TvSponsorRail sponsors={[]} shareUrl={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('les logos sont sur fond blanc, quelle que soit l’ambiance du club', () => {
    // Un logo de partenaire est fourni pour du blanc : posé sur un fond sombre, la moitié
    // des logos disparaît.
    const { container } = mount(<TvSponsorRail sponsors={[sponsor('a', 'Alpha', true)]} shareUrl={null} />);
    const tile = container.querySelector('img[alt="Alpha"]')!.parentElement!;
    expect(tile).toHaveStyle({ background: '#fff' });
  });
});

describe('le partage à la une / bandeau', () => {
  it('un partenaire à la une n’est jamais dans les deux à la fois', () => {
    // C'est l'appelant (DrawTv) qui répartit ; ce test fige la règle : la colonne prend les
    // `pinned`, le bandeau prend le reste — sauf écran étroit, où tout retombe en bas.
    const all = [sponsor('a', 'Alpha', true), sponsor('b', 'Beta'), sponsor('c', 'Gamma')];
    const pinned = all.filter((s) => s.pinned);
    const rest = all.filter((s) => !s.pinned);
    expect(pinned.map((s) => s.name)).toEqual(['Alpha']);
    expect(rest.map((s) => s.name)).toEqual(['Beta', 'Gamma']);

    mount(<TvSponsorRail sponsors={pinned} shareUrl={null} />);
    const rail = screen.getByTestId('tv-featured');
    expect(within(rail).getByAltText('Alpha')).toBeInTheDocument();
    expect(within(rail).queryByAltText('Beta')).not.toBeInTheDocument();
  });
});

describe('TvSponsorRail — le partenaire à la une', () => {
  it('plusieurs à la une se RELAIENT au même emplacement, chacun annoncé une fois', () => {
    // Un emplacement vendu se voit en grand : pas de vignettes qui se partagent la hauteur.
    mount(<TvSponsorRail sponsors={[sponsor('a', 'Alpha', true), sponsor('b', 'Beta', true)]} shareUrl={null} />);
    expect(screen.getByText('Nos partenaires à la une')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Alpha' })).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: 'Beta' })).toHaveLength(1);
    const layer = (name: string) => screen.getByAltText(name).parentElement!.parentElement!;
    expect(layer('Alpha')).toHaveStyle({ opacity: '1' });
    expect(layer('Beta')).toHaveStyle({ opacity: '0' });
  });

  it('un seul : « Notre partenaire à la une », sans relais', () => {
    mount(<TvSponsorRail sponsors={[sponsor('a', 'Alpha', true)]} shareUrl={null} />);
    expect(screen.getByText('Notre partenaire à la une')).toBeInTheDocument();
  });
});
