import { fireEvent, render, screen } from '@testing-library/react';
import { DrawScoreSheet } from '@/components/tournament/DrawScoreSheet';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { DrawMatch } from '@/lib/api';
import type { ScoreFormatKey } from '@/lib/tournament/scoreFormat';

const match = {
  id: 'm1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 8,
  teamA: { regId: 'a', seed: 1, players: ['Martin', 'Bernard'] as [string, string] },
  teamB: { regId: 'b', seed: 5, players: ['Garcia', 'Mora'] as [string, string] },
  teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null,
  walkover: false, winnerRank: null, loserRank: null, playedAt: null,
  startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
} as DrawMatch;

const noop = () => {};
const mount = (scoreFormat: ScoreFormatKey) =>
  render(
    <ThemeProvider>
      <DrawScoreSheet match={match} scoreFormat={scoreFormat} onSubmit={noop} onClear={noop} onClose={noop} />
    </ThemeProvider>,
  );

describe('DrawScoreSheet', () => {
  it('rend une seule colonne en set de 9', () => {
    mount('D1');
    expect(screen.getAllByLabelText(/Éq\. 1 · Set de 9/)).toHaveLength(1);
    expect(screen.queryByLabelText(/Set 2/)).toBeNull();
  });

  it('rend trois colonnes et nomme le super tie-break', () => {
    mount('B1');
    expect(screen.getByLabelText('Éq. 1 · Set 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Éq. 1 · Set 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Éq. 1 · Super TB')).toBeInTheDocument();
    expect(screen.getByText('en 10 points')).toBeInTheDocument();
  });

  it('nomme la troisième colonne « Set 3 » sans tie-break décisif', () => {
    mount('A1');
    expect(screen.getByLabelText('Éq. 1 · Set 3')).toBeInTheDocument();
    expect(screen.queryByText(/en 10 points/)).toBeNull();
  });

  // Cas vécu : 9-7 en un seul set sur un tournoi « 2 sets + super TB ». Le bouton
  // restait actif, le serveur refusait, et le J/A lisait « Saisie invalide. » derrière.
  it('refuse un seul set dans un format à deux, et dit pourquoi', () => {
    mount('B1');
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set 1'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set 1'), { target: { value: '7' } });
    expect(screen.getByRole('button', { name: 'Enregistrer le score' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('2 sets minimum : saisissez le Set 2');
  });

  it('demande le super tie-break à un set partout', () => {
    mount('B1');
    const set = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    set('Éq. 1 · Set 1', '6'); set('Éq. 2 · Set 1', '3');
    set('Éq. 1 · Set 2', '4'); set('Éq. 2 · Set 2', '6');
    expect(screen.getByRole('status')).toHaveTextContent('Égalité : saisissez le Super TB');
    set('Éq. 1 · Super TB', '10'); set('Éq. 2 · Super TB', '8');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Enregistrer le score' })).toBeEnabled();
  });

  it('les raccourcis remplissent la case active puis passent à la suivante', () => {
    mount('B1');
    // Set à 6 : raccourcis 0..7, pas plus.
    expect(screen.getByRole('button', { name: 'Mettre 7' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mettre 8' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mettre 6' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mettre 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mettre 6' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mettre 4' }));
    expect(screen.getByLabelText('Éq. 1 · Set 1')).toHaveValue('6');
    expect(screen.getByLabelText('Éq. 2 · Set 1')).toHaveValue('3');
    expect(screen.getByLabelText('Éq. 2 · Set 2')).toHaveValue('4');
    // Le verdict est lu AVANT d'enregistrer.
    expect(screen.getByText('Victoire de Martin / Bernard')).toBeInTheDocument();
    expect(screen.getByText(/2 sets à 0/)).toBeInTheDocument();
  });

  it('le forfait nomme le binôme et envoie le vainqueur imposé', () => {
    const onSubmit = jest.fn();
    render(
      <ThemeProvider>
        <DrawScoreSheet match={match} scoreFormat="B1" onSubmit={onSubmit} onClear={noop} onClose={noop} />
      </ThemeProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Forfait Éq. 1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Forfait / abandon…' }));
    expect(screen.getByRole('button', { name: 'Forfait Éq. 1' })).toHaveTextContent('Martin / Bernard');
    fireEvent.click(screen.getByRole('button', { name: 'Forfait Éq. 1' }));
    expect(onSubmit).toHaveBeenCalledWith({ winner: 2, forfeitTeam: 1 });
  });

  it('accepte un seul set dans un format à un set', () => {
    mount('D2');
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set de 9'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set de 9'), { target: { value: '7' } });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Enregistrer le score' })).toBeEnabled();
  });
});
