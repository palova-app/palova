import { render, screen } from '@testing-library/react';
import { LevelChip } from '../../../components/player/LevelChip';
import { LevelBadge } from '../../../components/player/LevelBadge';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const clubVal: { club: { levelSystemEnabled?: boolean } | null } = { club: { levelSystemEnabled: true } };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

const lvl = { level: 4.2, tier: 'Intermédiaire', isProvisional: false, reliability: 92 };

it('LevelChip affiche le niveau quand activé', () => {
  clubVal.club = { levelSystemEnabled: true };
  render(<ThemeProvider><LevelChip level={lvl as any} /></ThemeProvider>);
  expect(screen.getByText('4.2')).toBeInTheDocument();
});
it('LevelChip ne rend rien quand désactivé', () => {
  clubVal.club = { levelSystemEnabled: false };
  const { container } = render(<ThemeProvider><LevelChip level={lvl as any} /></ThemeProvider>);
  expect(container).toBeEmptyDOMElement();
});
it('LevelBadge ne rend rien quand désactivé', () => {
  clubVal.club = { levelSystemEnabled: false };
  const { container } = render(<ThemeProvider><LevelBadge rating={{ level: 4.2, tier: 'Intermédiaire', isProvisional: false } as any} /></ThemeProvider>);
  expect(container).toBeEmptyDOMElement();
});
it('LevelBadge affiche la fiabilité en %', () => {
  clubVal.club = { levelSystemEnabled: true };
  render(<ThemeProvider><LevelBadge rating={{ level: 4.2, tier: 'Intermédiaire', isProvisional: true, reliability: 62 } as any} /></ThemeProvider>);
  expect(screen.getByText(/62\s*%/)).toBeInTheDocument();
});
it('LevelBadge affiche la fiabilité en mots quand wordedReliability', () => {
  clubVal.club = { levelSystemEnabled: true };
  render(<ThemeProvider><LevelBadge rating={{ level: 4.2, tier: 'Intermédiaire', isProvisional: false, reliability: 88 } as any} wordedReliability /></ThemeProvider>);
  expect(screen.getByText('niveau bien établi')).toBeInTheDocument();
  expect(screen.queryByText(/88\s*%/)).not.toBeInTheDocument();
  expect(screen.queryByRole('meter')).not.toBeInTheDocument();
});

// ⚠️ Un niveau provisoire porte DÉJÀ la pastille « en calibrage » : y ajouter les mots
// « encore en calibrage » disait deux fois la même chose dans la même ligne.
it('LevelBadge ne double pas la pastille « en calibrage » par les mêmes mots', () => {
  clubVal.club = { levelSystemEnabled: true };
  render(<ThemeProvider><LevelBadge rating={{ level: 4.2, tier: 'Intermédiaire', isProvisional: true, reliability: 62 } as any} wordedReliability /></ThemeProvider>);
  expect(screen.getByText('en calibrage')).toBeInTheDocument();
  expect(screen.queryByText('encore en calibrage')).not.toBeInTheDocument();
});
