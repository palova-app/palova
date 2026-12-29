import { render, screen } from '@testing-library/react';
import { HomeHero } from '../../../../components/platform/home/HomeHero';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('HomeHero', () => {
  it('salue par prénom et pose l\'en-tête tableau de bord (plus d\'accroche recherche)', () => {
    wrap(<HomeHero firstName="Emil" />);
    expect(screen.getByText(/Bonjour Emil/)).toBeInTheDocument();
    expect(screen.getByText(/Prêt à jouer/)).toBeInTheDocument();
    // Portée nationale, pas « tes clubs » : la recherche qui suit couvre tous les clubs Palova.
    expect(screen.getByText(/vos parties — et tous les clubs Palova/)).toBeInTheDocument();
    expect(screen.queryByText(/tes clubs/)).toBeNull();
    // L'ancienne accroche recherche a déménagé dans la porte Découvrir.
    expect(screen.queryByText(/Où veux-tu jouer/)).toBeNull();
  });

  it('sans prénom → salutation générique', () => {
    wrap(<HomeHero firstName={null} />);
    expect(screen.getByText('Bonjour')).toBeInTheDocument();
    expect(screen.getByText(/Prêt à jouer/)).toBeInTheDocument();
  });
});
