import { render, screen, fireEvent } from '@testing-library/react';
import { SportPicker, SportOption } from '../../../components/booking/SportPicker';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const sports: SportOption[] = [
  { id: 'p', name: 'Padel', icon: null },
  { id: 't', name: 'Tennis', icon: null },
  { id: 's', name: 'Squash', icon: null },
];

function setup(selectedIds: string[]) {
  const onChange = jest.fn();
  render(<ThemeProvider><SportPicker sports={sports} selectedIds={selectedIds} onChange={onChange} /></ThemeProvider>);
  return onChange;
}

describe('SportPicker', () => {
  it('montre TOUS les sports d\'emblée, sans rien à déplier', () => {
    setup(['p']);
    expect(screen.getByRole('group', { name: 'Sports affichés' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Padel' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Tennis' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('checkbox', { name: 'Squash' })).toHaveAttribute('aria-checked', 'false');
  });

  it('allume un sport → onChange dans l\'ordre du club', () => {
    const onChange = setup(['t']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Padel' }));
    expect(onChange).toHaveBeenCalledWith(['p', 't']);
  });

  it('éteint un sport quand il en reste au moins un', () => {
    const onChange = setup(['p', 't']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tennis' }));
    expect(onChange).toHaveBeenCalledWith(['p']);
  });

  it('empêche d\'éteindre le dernier sport', () => {
    const onChange = setup(['p']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Padel' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
