import { render, screen } from '@testing-library/react';
import { LevelSourceNote, LEVEL_SOURCE_PLAIN } from '../../../components/player/LevelSourceNote';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const wrap = () =>
  render(<ThemeProvider><LevelSourceNote /></ThemeProvider>);

describe('LevelSourceNote', () => {
  it('crédite « grille Padel Magazine »', () => {
    wrap();
    expect(screen.getByText('grille Padel Magazine')).toBeInTheDocument();
  });

  // ⚠️ La grille vivait dans une feuille modale montée ici (`LevelGridSheet`, supprimée le
  // 2026-08-12) : elle n'avait donc pas d'URL, rien à envoyer à un joueur qui demande « ça veut
  // dire quoi, 4,3 ? », et rien vers quoi pointer depuis les deux FAQ. C'est une PAGE.
  it('mène à la page /niveaux (plus de feuille modale)', () => {
    wrap();
    expect(screen.getByRole('link', { name: /grille Padel Magazine/ })).toHaveAttribute('href', '/niveaux');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('la mention crédite Padel Magazine', () => {
    expect(LEVEL_SOURCE_PLAIN).toMatch(/Padel Magazine/);
  });
});
