import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { AccentPicker } from '@/components/admin/settings/AccentPicker';

const wrap = (value: string, onChange = jest.fn()) => {
  render(<ThemeProvider><AccentPicker value={value} onChange={onChange} /></ThemeProvider>);
  return onChange;
};

describe('AccentPicker', () => {
  it('affiche les 24 teintes du catalogue avec leur nom', () => {
    wrap('#096aca');
    expect(screen.getAllByRole('button', { name: /^(Bleu|Vert|Or|Braise|Prune|Ardoise) / })).toHaveLength(24);
    expect(screen.getByRole('button', { name: 'Bleu profond' })).toBeInTheDocument();
  });

  it('choisir une pastille remonte son hex', () => {
    const onChange = wrap('#096aca');
    fireEvent.click(screen.getByRole('button', { name: 'Vert franc' }));
    expect(onChange).toHaveBeenCalledWith('#009c4f');
  });

  it('marque la teinte courante comme sélectionnée', () => {
    wrap('#009c4f');
    expect(screen.getByRole('button', { name: 'Vert franc' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Bleu profond' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('la saisie libre remonte la valeur telle quelle', () => {
    const onChange = wrap('#096aca');
    fireEvent.change(screen.getByLabelText('Couleur personnalisée'), { target: { value: '#123456' } });
    expect(onChange).toHaveBeenCalledWith('#123456');
  });

  // Le blanc se confond avec la surface du thème clair ; sa plus proche du catalogue
  // par distance RVB est Prune clair (#ffaaf7, distance 7289).
  it('affiche l’avertissement et propose la teinte proche pour une couleur illisible', () => {
    const onChange = wrap('#ffffff');
    expect(screen.getByText(/se confond avec le fond des cartes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Utiliser/ }));
    expect(onChange).toHaveBeenCalledWith('#ffaaf7');
  });

  it('n’affiche aucun avertissement pour une teinte du catalogue', () => {
    wrap('#3489ec');
    expect(screen.queryByText(/se confond avec le fond des cartes/)).not.toBeInTheDocument();
  });
});
