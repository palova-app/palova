import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkTableTile } from '../../../components/tournament/MarkTableTile';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const reg = {
  id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE', waitlistPosition: null,
  captain: { userId: 'c1', firstName: 'Bernard', lastName: 'X', avatarUrl: null, phone: null, membershipNo: null, presence: 'ABSENT' as const, sex: null },
  partner: { userId: 'p1', firstName: 'Andre', lastName: 'Y', avatarUrl: null, phone: null, membershipNo: '999', presence: 'PRESENT' as const, sex: null },
};

it('tap sur un joueur cycle la présence', async () => {
  const onTapPlayer = jest.fn();
  render(<ThemeProvider><MarkTableTile reg={reg} onTapPlayer={onTapPlayer} onOpenMenu={jest.fn()} onOpenPairMenu={jest.fn()} /></ThemeProvider>);
  await userEvent.click(screen.getByText('Bernard X'));
  expect(onTapPlayer).toHaveBeenCalledWith('r1', 'CAPTAIN');
});

it('tap sur ⋮ ouvre le menu (onOpenMenu appelé avec regId + side)', async () => {
  const onOpenMenu = jest.fn();
  render(<ThemeProvider><MarkTableTile reg={reg} onTapPlayer={jest.fn()} onOpenMenu={onOpenMenu} onOpenPairMenu={jest.fn()} /></ThemeProvider>);
  await userEvent.click(screen.getByRole('button', { name: /options pour bernard x/i }));
  expect(onOpenMenu).toHaveBeenCalledWith('r1', 'CAPTAIN');
});
