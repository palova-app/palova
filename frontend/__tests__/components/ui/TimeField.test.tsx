// __tests__/components/ui/TimeField.test.tsx
import { render, screen, fireEvent, within } from '@testing-library/react';
import { TimeField } from '../../../components/ui/TimeField';
import { DialogShell } from '../../../components/ui/DialogShell';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

Element.prototype.scrollIntoView = jest.fn();

function renderTF(props: Partial<React.ComponentProps<typeof TimeField>> = {}) {
  const onChange = jest.fn();
  render(
    <ThemeProvider>
      <TimeField value="09:00" onChange={onChange} ariaLabel="Heure de début" {...props} />
    </ThemeProvider>,
  );
  return { onChange };
}

describe('TimeField', () => {
  it('saisie tolérante : "930" normalise en 09:30 au blur', () => {
    const { onChange } = renderTF();
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.change(input, { target: { value: '930' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith('09:30');
  });

  it('saisie tolérante : "9" → 09:00, "1730" → 17:30', () => {
    const { onChange } = renderTF();
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith('09:00');
    fireEvent.change(input, { target: { value: '1730' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith('17:30');
  });

  it('saisie invalide au blur : revient silencieusement à la valeur précédente', () => {
    const { onChange } = renderTF({ value: '09:00' });
    const input = screen.getByRole('textbox', { name: 'Heure de début' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('09:00');
  });

  it('ouvre une liste ancrée sur la valeur courante (marquée), pas seulement la première entrée', () => {
    renderTF({ value: '14:00' });
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.focus(input);
    const list = screen.getByRole('dialog', { name: 'Choisir une heure' });
    const firstOption = within(list).getAllByRole('button')[0];
    expect(firstOption).toHaveTextContent('06:00');
    const selected = within(list).getByRole('button', { name: '14:00' });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('une valeur hors catalogue (23:59) apparaît en tête, sélectionnable', () => {
    const { onChange } = renderTF({ value: '23:59' });
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.focus(input);
    const list = screen.getByRole('dialog', { name: 'Choisir une heure' });
    const firstOption = within(list).getAllByRole('button')[0];
    expect(firstOption).toHaveTextContent('23:59');
    expect(firstOption).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(firstOption);
    expect(onChange).toHaveBeenLastCalledWith('23:59');
  });

  it('Échap ferme la liste sans toucher à la valeur ni fermer le dialogue hôte', () => {
    const onClose = jest.fn();
    render(
      <ThemeProvider>
        <DialogShell title="Test" onClose={onClose}>
          <TimeField value="09:00" onChange={jest.fn()} ariaLabel="Heure de début" />
        </DialogShell>
      </ThemeProvider>,
    );
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '17' } });
    expect(screen.getByRole('dialog', { name: 'Choisir une heure' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Choisir une heure' })).not.toBeInTheDocument();
    expect(input).toHaveValue('09:00');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('les flèches déplacent la sélection et Entrée la valide', () => {
    const { onChange } = renderTF({ value: '09:00' });
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('09:15');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('09:15');
  });

  it('champ vide : la liste s\'ancre sur defaultTime, pas sur 06:00', () => {
    renderTF({ value: '', defaultTime: '18:00' });
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.focus(input);
    const list = screen.getByRole('dialog', { name: 'Choisir une heure' });
    expect(within(list).getByRole('button', { name: '18:00' })).toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('le blur ferme la liste (pas de panneau orphelin après Tab)', () => {
    renderTF();
    const input = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.focus(input);
    expect(screen.getByRole('dialog', { name: 'Choisir une heure' })).toBeInTheDocument();
    fireEvent.blur(input);
    expect(screen.queryByRole('dialog', { name: 'Choisir une heure' })).not.toBeInTheDocument();
  });
});
