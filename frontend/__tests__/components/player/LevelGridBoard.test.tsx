import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { LevelGridBoard } from '@/components/player/LevelGridBoard';

// useTheme exige un ThemeProvider (cf. PlayerPills.test.tsx).
const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('LevelGridBoard', () => {
  it('rend les huit paliers', () => {
    wrap(<LevelGridBoard />);
    expect(screen.getByRole('heading', { name: /Les 8 niveaux de padel/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Débutant' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Élite' })).toBeInTheDocument();
  });

  // Les mascottes ont été retirées le 2026-09-30 : la jauge de raquettes est le SEUL dessin
  // du palier.
  it('chaque palier porte sa jauge de raquettes, et rien d\'autre', () => {
    wrap(<LevelGridBoard />);
    expect(screen.getAllByRole('img')).toHaveLength(8);
    expect(screen.getByRole('img', { name: '1 raquettes sur 8' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '8 raquettes sur 8' })).toBeInTheDocument();
  });
});
