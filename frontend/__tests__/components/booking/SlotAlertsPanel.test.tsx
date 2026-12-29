import { render, screen, fireEvent } from '@testing-library/react';
import { SlotAlertsPanel } from '../../../components/booking/SlotAlertsPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import type { SlotAlert } from '../../../lib/api';

const oneOff: SlotAlert = {
  id: 'sa1', recurring: false,
  windowStart: '2030-06-13T16:00:00.000Z', windowEnd: '2030-06-13T19:00:00.000Z',
  daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
};
const recurring: SlotAlert = {
  id: 'sa2', recurring: true, windowStart: null, windowEnd: null,
  daysOfWeek: [1, 3], fromHm: '18:00', toHm: '21:00', endsAt: null,
};

function panel(alerts: SlotAlert[], onDelete = jest.fn(), onCreate = jest.fn()) {
  render(
    <ThemeProvider>
      <SlotAlertsPanel alerts={alerts} timezone="Europe/Paris" onDeleteAlert={onDelete} onCreateAlert={onCreate} />
    </ThemeProvider>,
  );
  return { onDelete, onCreate };
}

describe('SlotAlertsPanel', () => {
  it("dit explicitement quand il n'y a aucune alerte", () => {
    panel([]);
    expect(screen.getByText(/aucune alerte active/i)).toBeInTheDocument();
  });

  it('rend une pastille par alerte, récurrentes en tête', () => {
    panel([oneOff, recurring]);
    expect(screen.getByText('Lun. Mer. · 18h → 21h')).toBeInTheDocument();
    const suppr = screen.getAllByRole('button', { name: /supprimer l'alerte/i });
    expect(suppr).toHaveLength(2);
    expect(suppr[0]).toHaveAccessibleName(/Lun\. Mer\./);
  });

  it("n'annonce le quota que lorsque la famille est pleine", () => {
    panel([oneOff, recurring]);
    expect(screen.queryByText(/quota atteint/i)).not.toBeInTheDocument();
  });

  it('annonce la famille pleine', () => {
    panel([oneOff, { ...oneOff, id: 'sa3' }, { ...oneOff, id: 'sa4' }]);
    expect(screen.getByText(/quota atteint : ponctuelles 3\/3/i)).toBeInTheDocument();
  });

  it('remonte la suppression et la création', () => {
    const { onDelete, onCreate } = panel([oneOff]);
    fireEvent.click(screen.getByRole('button', { name: /supprimer l'alerte/i }));
    expect(onDelete).toHaveBeenCalledWith('sa1');
    fireEvent.click(screen.getByRole('button', { name: /créer une alerte/i }));
    expect(onCreate).toHaveBeenCalled();
  });
});
