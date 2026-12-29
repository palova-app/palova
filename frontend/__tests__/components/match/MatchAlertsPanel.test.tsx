import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { MatchAlertsPanel } from '@/components/match/MatchAlertsPanel';
import type { MatchAlert } from '@/lib/api';

const oneOff = (id: string): MatchAlert => ({
  id, recurring: false, windowStart: '2026-07-17T16:00:00.000Z', windowEnd: '2026-07-17T19:00:00.000Z',
  daysOfWeek: [], fromHm: null, toHm: null, endsAt: null, targetLevelMin: null, targetLevelMax: null,
});
const recurring = (id: string): MatchAlert => ({
  id, recurring: true, windowStart: null, windowEnd: null,
  daysOfWeek: [1, 3], fromHm: '08:00', toHm: '09:00', endsAt: null, targetLevelMin: null, targetLevelMax: null,
});

function renderPanel(alerts: MatchAlert[]) {
  const onDeleteAlert = jest.fn();
  const onCreateAlert = jest.fn();
  render(<ThemeProvider><MatchAlertsPanel alerts={alerts} timezone="Europe/Paris" onDeleteAlert={onDeleteAlert} onCreateAlert={onCreateAlert} /></ThemeProvider>);
  return { onDeleteAlert, onCreateAlert };
}

describe('MatchAlertsPanel', () => {
  it('0 alerte : message + CTA, aucune pastille', () => {
    renderPanel([]);
    expect(screen.getByText('Aucune alerte active.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /supprimer l'alerte/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /créer une alerte/i })).toBeInTheDocument();
  });

  it('une pastille par alerte, chacune nommant son objet', () => {
    renderPanel([oneOff('a1'), recurring('r1')]);
    expect(screen.getAllByRole('button', { name: /supprimer l'alerte/i })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Lun\. Mer\. · 8h → 9h/ })).toBeInTheDocument();
  });

  it("n'annonce aucun quota tant qu'aucune famille n'est pleine", () => {
    renderPanel([recurring('r1'), oneOff('o1')]);
    expect(screen.queryByText(/quota atteint/i)).not.toBeInTheDocument();
  });

  it('annonce la famille pleine', () => {
    renderPanel([recurring('r1'), recurring('r2'), oneOff('o1')]);
    expect(screen.getByText(/quota atteint : récurrentes 2\/2/i)).toBeInTheDocument();
  });

  it('supprime avec le bon id (récurrentes rendues avant ponctuelles)', () => {
    const { onDeleteAlert } = renderPanel([oneOff('a1'), recurring('r1')]);
    fireEvent.click(screen.getAllByRole('button', { name: /supprimer l'alerte/i })[0]);
    expect(onDeleteAlert).toHaveBeenCalledWith('r1');
  });

  it('la CTA appelle onCreateAlert', () => {
    const { onCreateAlert } = renderPanel([oneOff('a1')]);
    fireEvent.click(screen.getByRole('button', { name: /créer une alerte/i }));
    expect(onCreateAlert).toHaveBeenCalled();
  });
});
