import { render, screen, fireEvent } from '@testing-library/react';
import { HourRangeFacetChip } from '../../../components/match/HourRangeFacetChip';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const bounds = { open: 8, close: 23 };

function renderChip(props: Partial<React.ComponentProps<typeof HourRangeFacetChip>> = {}) {
  const onChange = props.onChange ?? jest.fn();
  const utils = render(
    <ThemeProvider>
      <HourRangeFacetChip bounds={bounds} from={null} to={null} tint="#4d7cff" onChange={onChange} {...props} />
    </ThemeProvider>,
  );
  return { ...utils, onChange };
}

describe('HourRangeFacetChip', () => {
  it('replié : libellé « Heures », pas de bouton Effacer', () => {
    renderChip();
    expect(screen.getByRole('button', { name: /Heures/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Effacer les heures')).not.toBeInTheDocument();
  });

  it('actif : le libellé affiche la plage, un bouton Effacer apparaît', () => {
    renderChip({ from: '18:00', to: '21:00' });
    expect(screen.getByRole('button', { name: /18h → 21h/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Effacer les heures')).toBeInTheDocument();
  });

  it('clic : ouvre la grille de repères (role=group « Plage horaire »)', () => {
    renderChip();
    fireEvent.click(screen.getByRole('button', { name: /Heures/ }));
    expect(screen.getByRole('group', { name: 'Plage horaire' })).toBeInTheDocument();
  });

  it('deux taps résolvent la plage ET referment le popover', () => {
    const { onChange } = renderChip();
    fireEvent.click(screen.getByRole('button', { name: /Heures/ }));
    fireEvent.click(screen.getByRole('button', { name: '18h' }));
    fireEvent.click(screen.getByRole('button', { name: '21h' }));
    expect(onChange).toHaveBeenCalledWith('18:00', '21:00');
    expect(screen.queryByRole('group', { name: 'Plage horaire' })).not.toBeInTheDocument();
  });

  it('« Effacer » notifie (null, null) et referme', () => {
    const { onChange } = renderChip({ from: '18:00', to: '21:00' });
    fireEvent.click(screen.getByLabelText('Effacer les heures'));
    expect(onChange).toHaveBeenCalledWith(null, null);
  });

  it('Échap referme le popover sans notifier', () => {
    const { onChange } = renderChip();
    fireEvent.click(screen.getByRole('button', { name: /Heures/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Plage horaire' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
