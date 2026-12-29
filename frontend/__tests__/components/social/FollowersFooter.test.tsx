import { render, screen, fireEvent } from '@testing-library/react';
import { FollowersFooter } from '@/components/social/FollowersFooter';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: {
  accent: '#06c', onAccent: '#fff', surface: '#fff', surface2: '#eee', line: '#ccc',
  text: '#111', textMute: '#666', fontUI: 'sans-serif', fontDisplay: 'serif', mode: 'light',
} }) }));
jest.mock('@/lib/api', () => ({ assetUrl: (p: string | null) => p, api: { followUser: jest.fn() } }));

const follower = { id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, mutual: false };

it('le nom d un follower pointe vers son profil public', () => {
  render(<FollowersFooter followers={[follower]} slug="demo" token="t" anchorOpen onChange={jest.fn()} />);
  expect(screen.getByRole('link', { name: 'Léa M' })).toHaveAttribute('href', '/joueurs/u2');
});

it('replié par défaut, se déplie au clic', () => {
  render(<FollowersFooter followers={[follower]} slug="demo" token="t" onChange={jest.fn()} />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText(/Qui me suit/));
  expect(screen.getByRole('link', { name: 'Léa M' })).toBeInTheDocument();
});
