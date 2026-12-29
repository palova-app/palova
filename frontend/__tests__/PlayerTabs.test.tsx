import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { TournamentTabs } from '@/components/tournament/TournamentTabs';

const opts = [
  { value: 'accueil', label: 'Accueil' },
  { value: 'paires', label: 'Paires', count: 12 },
  { value: 'tableau', label: 'Tableau', live: true },
];
const mount = (value = 'accueil', onChange = jest.fn()) =>
  render(<ThemeProvider><TournamentTabs variant="page" ariaLabel="Sections" value={value} onChange={onChange} options={opts} /></ThemeProvider>);

describe('TournamentTabs — page', () => {
  it('porte le compteur des paires', () => {
    mount();
    expect(screen.getByRole('button', { name: /Paires\s*12/ })).toBeInTheDocument();
  });
  it('annonce le direct dans le nom accessible de l’onglet Tableau', () => {
    mount();
    expect(screen.getByRole('button', { name: /Tableau.*en direct/ })).toBeInTheDocument();
  });
  it('marque l’actif par aria-pressed et remonte le choix', () => {
    const onChange = jest.fn();
    mount('accueil', onChange);
    expect(screen.getByRole('button', { name: 'Accueil' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Paires/ }));
    expect(onChange).toHaveBeenCalledWith('paires');
  });
  it('n’a jamais de cadre : outline coupé, le focus clavier passe par :focus-visible', () => {
    mount();
    for (const b of screen.getAllByRole('button')) expect(b.style.outline).toBe('none');
  });
});
