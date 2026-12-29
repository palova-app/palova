import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ClubPitch } from '@/components/platform/ClubPitch';

describe('ClubPitch — bloc « Pour les clubs » de l’accueil', () => {
  it('annonce le modèle « 0 € par mois » avec les frais en ligne tirés de platformFee', () => {
    render(<ThemeProvider><ClubPitch /></ThemeProvider>);
    const prix = screen.getByTestId('club-pitch-prix');
    expect(prix).toHaveTextContent('0 € par mois pour votre club.');
    expect(prix).toHaveTextContent('Au comptoir, rien de plus.');
    expect(prix).toHaveTextContent('100 % de votre prix');
    expect(prix.textContent).toMatch(/0,10\s€ par place/);
  });

  it('ne parle plus de l’offre club pilote', () => {
    render(<ThemeProvider><ClubPitch /></ThemeProvider>);
    expect(screen.queryByText(/club pilote|12 mois offerts/i)).toBeNull();
  });
});
