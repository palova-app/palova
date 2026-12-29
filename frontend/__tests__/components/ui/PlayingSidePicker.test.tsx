import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { PlayingSidePicker } from '@/components/ui/PlayingSidePicker';

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('PlayingSidePicker', () => {
  it('propose les trois choix et remonte la valeur choisie', () => {
    const onChange = jest.fn();
    wrap(<PlayingSidePicker value={null} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Gauche' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Droite' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Peu importe' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Droite' }));
    expect(onChange).toHaveBeenCalledWith('RIGHT');
  });

  it('marque le choix courant', () => {
    wrap(<PlayingSidePicker value="BOTH" onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Peu importe' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Gauche' })).toHaveAttribute('aria-pressed', 'false');
  });

  // « Peu importe » est une VRAIE réponse : sans elle, rendre le champ obligatoire coincerait
  // le joueur qui n'a pas de côté de prédilection.
  it('« Peu importe » est un choix comme les autres, pas une absence de réponse', () => {
    const onChange = jest.fn();
    wrap(<PlayingSidePicker value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Peu importe' }));
    expect(onChange).toHaveBeenCalledWith('BOTH');
  });
});
