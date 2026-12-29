import { render, screen, fireEvent } from '@testing-library/react';
import { AgendaRail } from '../../../components/agenda/AgendaRail';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);
const cards = (n: number) => Array.from({ length: n }, (_, i) => <div key={i}>Carte {i + 1}</div>);

describe('AgendaRail', () => {
  it('rend les enfants, le compteur et un point cliquable par carte', () => {
    wrap(<AgendaRail countLabel="8 tournois" prevLabel="Préc" nextLabel="Suiv">{cards(8)}</AgendaRail>);
    expect(screen.getByText('8 tournois')).toBeInTheDocument();
    expect(screen.getByText('Carte 1')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Aller à la carte/ })).toHaveLength(8);
  });

  it('1 seule carte, ou plus de 12 → pas de points', () => {
    const { unmount } = wrap(<AgendaRail prevLabel="p" nextLabel="s">{cards(1)}</AgendaRail>);
    expect(screen.queryByRole('button', { name: /Aller à la carte/ })).not.toBeInTheDocument();
    unmount();
    wrap(<AgendaRail prevLabel="p" nextLabel="s">{cards(13)}</AgendaRail>);
    expect(screen.queryByRole('button', { name: /Aller à la carte/ })).not.toBeInTheDocument();
  });

  it("desktopRows 'auto' : 1 rangée jusqu'à 4 cartes, 2 au-delà", () => {
    const { container, unmount } = wrap(<AgendaRail prevLabel="p" nextLabel="s">{cards(4)}</AgendaRail>);
    expect((container.querySelector('.ag-rail') as HTMLElement).style.getPropertyValue('--ag-rows')).toBe('repeat(1, auto)');
    unmount();
    const { container: c2 } = render(
      <ThemeProvider><AgendaRail prevLabel="p" nextLabel="s">{cards(5)}</AgendaRail></ThemeProvider>,
    );
    expect((c2.querySelector('.ag-rail') as HTMLElement).style.getPropertyValue('--ag-rows')).toBe('repeat(2, auto)');
  });

  it('clic sur un point → défilement du rail', () => {
    const scrollTo = jest.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scrollTo, writable: true });
    wrap(<AgendaRail prevLabel="p" nextLabel="s">{cards(3)}</AgendaRail>);
    fireEvent.click(screen.getByRole('button', { name: 'Aller à la carte 2' }));
    expect(scrollTo).toHaveBeenCalled();
  });

  it('mobileColumns personnalisé → variable CSS posée ; défaut = plein cadre', () => {
    const { container, unmount } = wrap(<AgendaRail prevLabel="p" nextLabel="s" mobileColumns="272px">{cards(3)}</AgendaRail>);
    expect((container.querySelector('.ag-rail') as HTMLElement).style.getPropertyValue('--ag-mobile-cols')).toBe('272px');
    unmount();
    const { container: c2 } = render(
      <ThemeProvider><AgendaRail prevLabel="p" nextLabel="s">{cards(3)}</AgendaRail></ThemeProvider>,
    );
    expect((c2.querySelector('.ag-rail') as HTMLElement).style.getPropertyValue('--ag-mobile-cols')).toBe('calc(100% - 6px)');
  });

  // « Tout voir » (2026-09-13) : le bouton vit dans le rail, pas dans chaque section — les
  // trois sections de l'accueil doivent porter le MÊME geste.
  describe('dépliage « Tout voir »', () => {
    it('sans onToggleExpanded : aucun bouton (rails d’avant inchangés)', () => {
      wrap(<AgendaRail prevLabel="p" nextLabel="s">{cards(9)}</AgendaRail>);
      expect(screen.queryByRole('button', { name: /Tout voir/ })).not.toBeInTheDocument();
    });

    // 2026-09-28 : le bouton est TOUJOURS là dès une carte (il était caché sous 5 cartes, et
    // Emil ne le trouvait pas) ; il vit en haut, à côté du compteur.
    it('peu de cartes : le bouton est quand même là, sans nombre', () => {
      wrap(<AgendaRail prevLabel="p" nextLabel="s" countLabel="3 clubs" onToggleExpanded={jest.fn()}>{cards(3)}</AgendaRail>);
      expect(screen.getByRole('button', { name: 'Tout voir' })).toBeInTheDocument();
      expect(screen.getByText('3 clubs')).toBeInTheDocument();
    });

    it('aucune carte : pas de bouton', () => {
      wrap(<AgendaRail prevLabel="p" nextLabel="s" onToggleExpanded={jest.fn()}>{[]}</AgendaRail>);
      expect(screen.queryByRole('button', { name: /Tout voir/ })).not.toBeInTheDocument();
    });

    it('4 cartes mais un total plus grand (plafond de l’appelant) : le bouton annonce le TOTAL', () => {
      wrap(<AgendaRail prevLabel="p" nextLabel="s" total={31} onToggleExpanded={jest.fn()}>{cards(4)}</AgendaRail>);
      expect(screen.getByRole('button', { name: 'Tout voir · 31' })).toBeInTheDocument();
    });

    it('déplié : grille au lieu du rail, plus de points ni de flèches, et « Réduire »', () => {
      const onToggle = jest.fn();
      const { container, rerender } = wrap(
        <AgendaRail prevLabel="Préc" nextLabel="Suiv" expandedMin="340px" onToggleExpanded={onToggle}>{cards(6)}</AgendaRail>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Tout voir' }));
      expect(onToggle).toHaveBeenCalled();

      rerender(
        <ThemeProvider>
          <AgendaRail prevLabel="Préc" nextLabel="Suiv" expandedMin="340px" expanded onToggleExpanded={onToggle}>{cards(6)}</AgendaRail>
        </ThemeProvider>,
      );
      const grid = container.querySelector('.ag-grid') as HTMLElement;
      expect(grid).toBeTruthy();
      expect(container.querySelector('.ag-rail')).toBeNull();
      expect(grid.style.getPropertyValue('--ag-min')).toBe('340px');
      expect(screen.getByRole('button', { name: 'Réduire' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Aller à la carte/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Suiv' })).not.toBeInTheDocument();
    });
  });
});
