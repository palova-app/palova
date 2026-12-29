import { render, screen } from '@testing-library/react';
import { SuggestionsRow } from '@/components/social/SuggestionsRow';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: {
  accent: '#06c', onAccent: '#fff', surface: '#fff', surface2: '#eee', line: '#ccc',
  text: '#111', textMute: '#666', fontUI: 'sans-serif', fontDisplay: 'serif', mode: 'light',
} }) }));
jest.mock('@/lib/api', () => ({ assetUrl: (p: string | null) => p, api: { followUser: jest.fn() } }));
jest.mock('@/lib/hooks/useLevelSystem', () => ({ useLevelSystemEnabled: () => true }));

const suggestion = {
  id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, level: null,
  lastPlayedAt: '2026-07-01T10:00:00Z', playedCount: 2, requestable: true,
};

it('le nom d une suggestion pointe vers son profil public', () => {
  render(<SuggestionsRow suggestions={[suggestion]} slug="demo" token="t" now={null} onChange={jest.fn()} onMessage={jest.fn()} />);
  expect(screen.getByRole('link', { name: 'Léa M' })).toHaveAttribute('href', '/joueurs/u2');
});
