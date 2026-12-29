import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import qrcode from 'qrcode-generator';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { QrCode } from '@/components/ui/QrCode';

const mount = (value: string, props: Record<string, unknown> = {}) => render(
  <ThemeProvider><QrCode value={value} {...props} /></ThemeProvider>,
);

/** Le nombre de modules que la bibliothèque produit pour ce texte — la référence du test. */
const moduleCount = (value: string) => {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  return qr.getModuleCount();
};

describe('QrCode', () => {
  it('rend une image nommée, jamais un SVG muet', () => {
    mount('https://demo.palova.fr/tournois/t1', { title: 'Page du tournoi Open' });
    expect(screen.getByRole('img', { name: 'Page du tournoi Open' })).toBeInTheDocument();
  });

  it('se nomme « QR code » par défaut', () => {
    mount('https://demo.palova.fr/tournois/t1');
    expect(screen.getByRole('img', { name: 'QR code' })).toBeInTheDocument();
  });

  it('réserve la marge tranquille de 4 modules de chaque côté', () => {
    // ⚠️ Sans elle, un lecteur ne distingue plus le code de ce qui l'entoure — c'est LE défaut
    // du QR qui se lit à l'écran et refuse de se lire sur l'affiche.
    const value = 'https://demo.palova.fr/tournois/t1';
    const svg = mount(value).container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${moduleCount(value) + 8} ${moduleCount(value) + 8}`);
  });

  it('dessine les modules en UN seul path, pas un rect par module', () => {
    // Un QR de version moyenne dépasse le millier de modules : en rects séparés, le DOM enfle
    // et les jointures bavent à l'impression.
    const { container } = mount('https://demo.palova.fr/tournois/cmsik74me0000gckkdz98d9kf');
    expect(container.querySelectorAll('path')).toHaveLength(1);
    // Un seul rect : le fond clair.
    expect(container.querySelectorAll('rect')).toHaveLength(1);
    expect(container.querySelector('path')!.getAttribute('d')!.length).toBeGreaterThan(100);
  });

  it('grandit avec la longueur du texte', () => {
    const court = 'https://a.fr/t/1';
    const long = `https://demo.palova.fr/tournois/${'x'.repeat(120)}`;
    expect(moduleCount(long)).toBeGreaterThan(moduleCount(court));
    const petit = mount(court).container.querySelector('svg')!.getAttribute('viewBox');
    const grand = mount(long).container.querySelector('svg')!.getAttribute('viewBox');
    expect(petit).not.toBe(grand);
  });

  it('encode réellement la valeur — deux adresses donnent deux dessins', () => {
    const a = mount('https://demo.palova.fr/tournois/aaa').container.querySelector('path')!.getAttribute('d');
    const b = mount('https://demo.palova.fr/tournois/bbb').container.querySelector('path')!.getAttribute('d');
    expect(a).not.toBe(b);
  });

  it('respecte la taille demandée sans toucher au viewBox', () => {
    const svg = mount('https://demo.palova.fr/t', { size: 320 }).container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('320');
    expect(svg.getAttribute('height')).toBe('320');
  });
});
