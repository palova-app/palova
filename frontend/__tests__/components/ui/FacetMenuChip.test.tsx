import { render, screen, fireEvent } from '@testing-library/react';
import { FacetMenuChip } from '../../../components/ui/FacetMenuChip';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

function renderChip(over: Partial<React.ComponentProps<typeof FacetMenuChip>> = {}) {
  const props = {
    label: 'Quand', value: null as string | null, tint: '#4d7cff',
    open: false, onToggle: jest.fn(), onClear: jest.fn(),
    children: <div>contenu du panneau</div>,
    ...over,
  };
  render(<ThemeProvider><FacetMenuChip {...props} /></ThemeProvider>);
  return props;
}

describe('FacetMenuChip', () => {
  it('au repos : la puce dit le NOM de la facette, sans ✕', () => {
    renderChip();
    expect(screen.getByRole('button', { name: /Quand/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Effacer Quand')).not.toBeInTheDocument();
  });

  it('réglée : la puce porte la VALEUR et offre un ✕', () => {
    renderChip({ value: 'Demain · Soir' });
    expect(screen.getByRole('button', { name: /Demain · Soir/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Effacer Quand')).toBeInTheDocument();
  });

  it('le ✕ n’appelle QUE onClear, jamais onToggle', () => {
    const p = renderChip({ value: 'Soir' });
    fireEvent.click(screen.getByLabelText('Effacer Quand'));
    expect(p.onClear).toHaveBeenCalled();
    expect(p.onToggle).not.toHaveBeenCalled();
  });

  it('taper la puce demande la bascule au parent (état contrôlé)', () => {
    const p = renderChip();
    fireEvent.click(screen.getByRole('button', { name: /Quand/ }));
    expect(p.onToggle).toHaveBeenCalled();
  });

  it('fermée : le panneau n’est pas rendu', () => {
    renderChip();
    expect(screen.queryByText('contenu du panneau')).not.toBeInTheDocument();
  });

  it('ouverte : le panneau est rendu, sur sa propre ligne, et la puce est dépliée', () => {
    renderChip({ open: true });
    expect(screen.getByText('contenu du panneau')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quand/ })).toHaveAttribute('aria-expanded', 'true');
    // ⚠️ Le panneau prend TOUTE la ligne de la rangée de filtres (même mécanique que le
    // curseur de LevelFacetGroup) : sans ça il couperait la rangée en deux.
    expect(screen.getByTestId('facet-panel-quand')).toHaveStyle({ flexBasis: '100%' });
  });
});
