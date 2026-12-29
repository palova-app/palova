import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { LevelHero } from '@/components/player/LevelHero';
import type { MyRating } from '@/lib/api';
import type { Portrait } from '@/lib/level/leaderboardPortrait';

// useTheme exige un ThemeProvider (cf. PlayerPills.test.tsx).
const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const rating = (over: Partial<MyRating> = {}): MyRating => ({
  calibrated: true, level: 4.9, tier: 'Confirmé', isProvisional: false,
  reliability: 92, matchesPlayed: 57, ...over,
});

const portrait: Portrait = {
  lead: 'En repli : −0,9 de niveau ce mois-ci.',
  tags: ['En repli', 'Très actif'],
};

describe('LevelHero', () => {
  it('le niveau est le héros de la carte, sans aucun dessin', () => {
    wrap(<LevelHero rating={rating()} portrait={portrait} onRecalibrate={() => {}} />);
    expect(screen.getByText('4.9')).toBeInTheDocument();
    expect(screen.getByText('Confirmé')).toBeInTheDocument();
    // Mascotte, raquettes, escalier et blason essayés puis retirés le 2026-09-30 : le chiffre suffit.
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    // Confirmé couvre [4,5 ; 5,5[ : il manque 0,6 pour passer Avancé.
    expect(screen.getByText(/pour passer/).textContent).toMatch(/Encore \+0,6 pour passer Avancé/);
  });

  it('au dernier palier, plus rien à franchir', () => {
    wrap(<LevelHero rating={rating({ level: 7.8, tier: 'Élite' })} portrait={null} onRecalibrate={() => {}} />);
    expect(screen.getByText(/Tout en haut de l.échelle/)).toBeInTheDocument();
  });

  // ⚠️ Un VRAI bouton, pas un lien souligné : c'est l'unique action de la carte.
  it('« Réévaluer » est un bouton et déclenche le calibrage', () => {
    const onRecalibrate = jest.fn();
    wrap(<LevelHero rating={rating()} portrait={portrait} onRecalibrate={onRecalibrate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Réévaluer' }));
    expect(onRecalibrate).toHaveBeenCalledTimes(1);
  });

  it('porte la trajectoire et les traits de caractère', () => {
    wrap(<LevelHero rating={rating()} portrait={portrait} onRecalibrate={() => {}} />);
    expect(screen.getByText('En repli : −0,9 de niveau ce mois-ci.')).toBeInTheDocument();
    expect(screen.getByText('En repli')).toBeInTheDocument();
    expect(screen.getByText('Très actif')).toBeInTheDocument();
  });

  // ⚠️ Les traits ne sont PAS des boutons : une pastille pleine dit « clique-moi », et ces mots
  // ne mènent nulle part. Seul « Réévaluer » est cliquable dans cette carte.
  it('les traits de caractère ne sont pas cliquables', () => {
    wrap(<LevelHero rating={rating()} portrait={portrait} onRecalibrate={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('sans portrait, la carte se réduit au niveau', () => {
    wrap(<LevelHero rating={rating()} portrait={null} onRecalibrate={() => {}} />);
    expect(screen.getByText('4.9')).toBeInTheDocument();
    expect(screen.queryByText('En repli')).toBeNull();
  });

  it('un niveau provisoire est annoncé', () => {
    wrap(<LevelHero rating={rating({ isProvisional: true })} portrait={null} onRecalibrate={() => {}} />);
    expect(screen.getByText('en calibrage')).toBeInTheDocument();
  });

  // Le composant est monté par un appelant qui garde déjà `level != null` ; il ne doit pas
  // exploser si la garde saute.
  it('sans niveau, ne rend rien', () => {
    const { container } = wrap(
      <LevelHero rating={rating({ level: null })} portrait={null} onRecalibrate={() => {}} />,
    );
    expect(container.textContent).toBe('');
  });
});
