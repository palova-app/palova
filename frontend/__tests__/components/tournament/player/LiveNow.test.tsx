import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { LiveNow } from '@/components/tournament/player/LiveNow';
import type { PublicDrawMatch } from '@/lib/api';

const m = (id: string, over: Partial<PublicDrawMatch> = {}) => ({
  id, label: 'Tour 2', startedAt: '2026-09-22T10:00:00Z', winner: null, courtLabel: 'Court 3',
  teamA: { players: ['A1', 'A2'], seed: 1 }, teamB: { players: ['B1', 'B2'], seed: 8 }, sets: null,
  ...over,
}) as unknown as PublicDrawMatch;

const mount = (ms: PublicDrawMatch[], onSeeAll = jest.fn()) =>
  render(<ThemeProvider><LiveNow matches={ms} now={new Date('2026-09-22T10:20:00Z')} onSeeAll={onSeeAll} /></ThemeProvider>);

describe('LiveNow', () => {
  it('rien quand aucun match ne se joue', () => {
    const { container } = mount([m('a', { startedAt: null })]);
    expect(container).toBeEmptyDOMElement();
  });
  it('terrain en tête, puis les deux paires', () => {
    mount([m('a')]);
    expect(screen.getByText('Court 3')).toBeInTheDocument();
    expect(screen.getByText('A1 / A2')).toBeInTheDocument();
    expect(screen.getByText('B1 / B2')).toBeInTheDocument();
  });
  it('renvoie au tableau par un bouton nommé', () => {
    const onSeeAll = jest.fn();
    mount([m('a')], onSeeAll);
    fireEvent.click(screen.getByRole('button', { name: 'Voir le tableau' }));
    expect(onSeeAll).toHaveBeenCalled();
  });
});
