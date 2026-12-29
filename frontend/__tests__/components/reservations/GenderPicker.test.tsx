import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { GenderPicker } from '@/components/reservations/GenderPicker';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

it('rend les 3 options et surligne la valeur active', () => {
  wrap(<GenderPicker value={null} onChange={() => {}} />);
  expect(screen.getByRole('button', { name: 'Ouverte à tous' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Féminine' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mixte' })).toBeInTheDocument();
});

it('émet la valeur choisie', () => {
  const onChange = jest.fn();
  wrap(<GenderPicker value={null} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Féminine' }));
  expect(onChange).toHaveBeenCalledWith('WOMEN');
  fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
  expect(onChange).toHaveBeenCalledWith('MIXED');
});

// Le serveur refuse déjà (GENDER_ORGANIZER_NOT_FEMALE), mais laisser un homme cliquer
// « Féminine » pour lui répondre par une erreur est un mauvais parcours : on ferme la
// porte en amont et on dit pourquoi. `viewerSex` inconnu (profil pas chargé, sexe non
// renseigné) → on n'invente rien, l'option reste ouverte et le serveur tranchera.
describe('option Féminine réservée aux joueuses', () => {
  it('viewer homme → « Féminine » désactivée, avec le motif en sous-texte', () => {
    const onChange = jest.fn();
    wrap(<GenderPicker value={null} onChange={onChange} viewerSex="MALE" />);
    const feminine = screen.getByRole('button', { name: 'Féminine' });
    expect(feminine).toBeDisabled();
    expect(feminine).toHaveTextContent('Réservée aux joueuses');
    fireEvent.click(feminine);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('viewer homme → les autres options restent cliquables', () => {
    const onChange = jest.fn();
    wrap(<GenderPicker value={null} onChange={onChange} viewerSex="MALE" />);
    expect(screen.getByRole('button', { name: 'Mixte' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
    expect(onChange).toHaveBeenCalledWith('MIXED');
  });

  it('viewer femme → « Féminine » cliquable', () => {
    const onChange = jest.fn();
    wrap(<GenderPicker value={null} onChange={onChange} viewerSex="FEMALE" />);
    expect(screen.getByRole('button', { name: 'Féminine' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Féminine' }));
    expect(onChange).toHaveBeenCalledWith('WOMEN');
  });

  it('sexe inconnu → aucune restriction côté client', () => {
    wrap(<GenderPicker value={null} onChange={() => {}} viewerSex={null} />);
    expect(screen.getByRole('button', { name: 'Féminine' })).not.toBeDisabled();
  });
});
