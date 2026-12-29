import { render, screen, fireEvent } from '@testing-library/react';
import { CourtProfileLink } from '../../../components/court/CourtProfileLink';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('CourtProfileLink', () => {
  it('vue cartes : le geste est NOMMÉ (« Fiche »), pas un ⓘ nu', () => {
    const onClick = jest.fn();
    wrap(<CourtProfileLink name="Terrain 1" onClick={onClick} />);
    const b = screen.getByRole('button', { name: 'Voir la fiche de Terrain 1' });
    expect(b).toHaveTextContent('Fiche');
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });

  it('vue grille : la cible est le NOM du terrain, sans mot ajouté (colonne figée)', () => {
    const onClick = jest.fn();
    wrap(<CourtProfileLink name="Terrain 1" onClick={onClick} variant="row" />);
    const b = screen.getByRole('button', { name: 'Voir la fiche de Terrain 1' });
    expect(b).toHaveTextContent('Terrain 1');
    expect(b).not.toHaveTextContent('Fiche');
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });
});
