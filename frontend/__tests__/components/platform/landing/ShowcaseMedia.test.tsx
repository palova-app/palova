import { render, screen, act } from '@testing-library/react';
import { ShowcaseMedia } from '@/components/platform/landing/ShowcaseMedia';

type Cb = (entries: Array<{ isIntersecting: boolean }>) => void;
let observed: Cb | null = null;

beforeEach(() => {
  observed = null;
  (global as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
    constructor(cb: Cb) { observed = cb; }
    observe() {}
    disconnect() {}
  };
  window.matchMedia = jest.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never;
});

const base = { frame: 'phone' as const, still: '/vitrine/x', alt: 'Une capture de test assez longue' };

describe('ShowcaseMedia', () => {
  it('image seule : webp en srcset 1x/2x, texte alternatif', () => {
    render(<ShowcaseMedia media={base} />);
    const img = screen.getByRole('img', { name: base.alt });
    expect(img).toHaveAttribute('src', '/vitrine/x.webp');
    expect(img.getAttribute('srcset')).toBe('/vitrine/x.webp 1x, /vitrine/x@2x.webp 2x');
  });

  it('vidéo : pas chargée tant qu’on n’arrive pas dessus', () => {
    const { container } = render(<ShowcaseMedia media={{ ...base, video: '/vitrine/x.mp4' }} />);
    expect(container.querySelector('video source')).toBeNull();
    act(() => observed!([{ isIntersecting: true }]));
    const v = container.querySelector('video')!;
    expect(v.querySelector('source')).toHaveAttribute('src', '/vitrine/x.mp4');
    expect(v).toHaveAttribute('poster', '/vitrine/x.webp');
    expect(v.muted).toBe(true);
    expect(v).toHaveAttribute('playsinline');
    expect(v).toHaveAttribute('loop');
  });

  it('mouvement réduit : l’image fixe, jamais la vidéo', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} }) as never;
    const { container } = render(<ShowcaseMedia media={{ ...base, video: '/vitrine/x.mp4' }} />);
    act(() => observed?.([{ isIntersecting: true }]));
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('img', { name: base.alt })).toBeInTheDocument();
  });

  it('séquence : la première image d’abord', () => {
    render(<ShowcaseMedia media={{ ...base, sequence: ['/vitrine/s1', '/vitrine/s2'] }} />);
    expect(screen.getByRole('img', { name: base.alt })).toHaveAttribute('src', '/vitrine/s1.webp');
  });
});
