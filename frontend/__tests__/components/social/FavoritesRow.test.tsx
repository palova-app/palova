import { render, screen, fireEvent } from '@testing-library/react';
import { FavoritesRow } from '@/components/social/FavoritesRow';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: {
  accent: '#06c', onAccent: '#fff', surface: '#fff', surface2: '#eee', line: '#ccc',
  text: '#111', textMute: '#666', fontUI: 'sans-serif', fontDisplay: 'serif', mode: 'light',
} }) }));
jest.mock('@/lib/api', () => ({ assetUrl: (p: string | null) => p }));

const fav = { id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, mutual: false };

it('la barre d actions dépliée pointe le nom vers le profil public', () => {
  render(<FavoritesRow favorites={[fav]} onMessage={jest.fn()} onInvite={jest.fn()} onRemove={jest.fn()} />);
  fireEvent.click(screen.getByText('Léa'));
  expect(screen.getByRole('link', { name: 'Léa M' })).toHaveAttribute('href', '/joueurs/u2');
});
