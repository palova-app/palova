import { render, screen, fireEvent } from '@testing-library/react';
import { QuandPanel } from '../../../components/match/QuandPanel';
import { WHEN_DEFAULT } from '../../../lib/match/partiesWhen';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

function renderPanel(over: Partial<React.ComponentProps<typeof QuandPanel>> = {}) {
  const props = {
    when: WHEN_DEFAULT,
    bounds: { open: 8, close: 23 },
    offPeakHours: null as Record<number, { start: number; end: number }[]> | null,
    onDayPresetChange: jest.fn(),
    onDayRangeChange: jest.fn(),
    onTimeOfDayChange: jest.fn(),
    onHourRangeChange: jest.fn(),
    ...over,
  };
  render(<ThemeProvider><QuandPanel {...props} /></ThemeProvider>);
  return props;
}

describe('QuandPanel', () => {
  it('offre les préréglages de jour et notifie', () => {
    const p = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Demain' }));
    expect(p.onDayPresetChange).toHaveBeenCalledWith('tomorrow');
  });

  it('offre les tranches horaires et notifie', () => {
    const p = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    expect(p.onTimeOfDayChange).toHaveBeenCalledWith('evening');
  });

  // ⚠️ Un club qui n'utilise pas les heures creuses ne doit pas voir deux options qui ne
  // trieraient rien — même règle que la facette Sport sous 2 sports.
  it('club SANS heures creuses : ni « Creuses » ni « Pleines »', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Creuses' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pleines' })).toBeNull();
  });

  it('club AVEC heures creuses : les deux options apparaissent et notifient', () => {
    const p = renderPanel({ offPeakHours: { 1: [{ start: 12, end: 14 }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Creuses' }));
    expect(p.onTimeOfDayChange).toHaveBeenCalledWith('offPeak');
    expect(screen.getByRole('button', { name: 'Pleines' })).toBeInTheDocument();
  });

  it('la puce active suit l’état', () => {
    renderPanel({ when: { ...WHEN_DEFAULT, dayPreset: 'today', timeOfDay: 'morning' } });
    expect(screen.getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Matin' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('une plage d’heures custom éteint les tranches', () => {
    renderPanel({ when: { ...WHEN_DEFAULT, hourFrom: '18:00', hourTo: '21:00' } });
    expect(screen.getByRole('button', { name: 'Toute la journée' })).toHaveAttribute('aria-pressed', 'false');
  });
});
