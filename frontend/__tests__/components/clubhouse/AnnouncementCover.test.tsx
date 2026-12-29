import { render } from '@testing-library/react';
import { AnnouncementCover } from '@/components/clubhouse/AnnouncementCover';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import type { Cover } from '@/lib/club/announcementCover';

const cover = (over: Partial<Cover> = {}): Cover =>
  ({ motif: 'bracket', tint: 'accent', seed: 12345, rotate: 3, density: 1, ...over });

const draw = (c: Cover) => render(<ThemeProvider><AnnouncementCover cover={c} /></ThemeProvider>);

describe('AnnouncementCover', () => {
  it('rend un SVG décoratif, invisible pour les lecteurs d écran', () => {
    const { container } = draw(cover());
    const svg = container.querySelector('svg')!;
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('chaque motif a sa propre signature de tracé', () => {
    const seen = new Set<string>();
    for (const motif of ['bracket', 'arcs', 'stripes', 'grid'] as const) {
      const { container, unmount } = draw(cover({ motif }));
      const svg = container.querySelector('svg')!;
      expect(svg).toHaveAttribute('data-motif', motif);
      seen.add(svg.innerHTML);
      unmount();
    }
    // 4 motifs → 4 tracés distincts (aucun motif n'en recopie un autre).
    expect(seen.size).toBe(4);
  });

  it('la teinte « coral » n emprunte pas l accent du club', () => {
    const { container } = draw(cover({ tint: 'coral' }));
    expect(container.innerHTML).toContain(ACCENTS.coral);
  });

  it('l inclinaison du seed est appliquée au motif', () => {
    const { container } = draw(cover({ rotate: -5 }));
    expect(container.querySelector('[data-motif] > g')?.getAttribute('transform')).toContain('rotate(-5');
  });
});
