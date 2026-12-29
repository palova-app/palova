import { render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { RankingTab } from '@/components/tournament/player/RankingTab';

const ranking = Array.from({ length: 6 }, (_, i) => ({
  rank: i + 1, players: [`J${i + 1}a`, `J${i + 1}b`] as [string, string], points: null as number | null,
}));
const mount = (status: 'RUNNING' | 'COMPLETED', myRank: number | null = null) =>
  render(<ThemeProvider><RankingTab ranking={ranking} drawStatus={status} myRank={myRank} /></ThemeProvider>);

describe('RankingTab', () => {
  it('terminé → un podium de trois marches, le vainqueur au centre', () => {
    mount('COMPLETED');
    const steps = within(screen.getByRole('list', { name: 'Podium' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveTextContent('Vainqueur');
  });
  it('en cours → aucun podium, la liste commence au 1er', () => {
    mount('RUNNING');
    expect(screen.queryByRole('list', { name: 'Podium' })).not.toBeInTheDocument();
    expect(screen.getByText('J1a / J1b')).toBeInTheDocument();
  });
  it('terminé → la liste reprend au 4ᵉ, sans doublon du podium', () => {
    mount('COMPLETED');
    expect(screen.queryByText('J1a / J1b')).not.toBeInTheDocument();
    expect(screen.getByText('J4a / J4b')).toBeInTheDocument();
  });
  it('ma place hors podium → annoncée', () => {
    mount('COMPLETED', 5);
    expect(screen.getByText('Votre place : 5ᵉ sur 6')).toBeInTheDocument();
  });
  it('ma place sur le podium → pas d’annonce en double', () => {
    mount('COMPLETED', 2);
    expect(screen.queryByText(/Votre place/)).not.toBeInTheDocument();
  });
  it('aucun point → jamais « 0 pt »', () => {
    mount('COMPLETED');
    expect(screen.queryByText(/0 pts?/)).not.toBeInTheDocument();
  });
});

describe('RankingTab — aucune place encore', () => {
  it('dit ce qui va arriver au lieu d’un onglet vide', () => {
    render(<ThemeProvider><RankingTab ranking={[]} drawStatus="RUNNING" myRank={null} /></ThemeProvider>);
    expect(screen.getByText('Classement à venir')).toBeInTheDocument();
  });
});
