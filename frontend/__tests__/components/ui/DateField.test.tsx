import { render, screen, fireEvent } from '@testing-library/react';
import { DateField } from '../../../components/ui/DateField';
import { DialogShell } from '../../../components/ui/DialogShell';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

describe('DateField', () => {
  it('ouvre le calendrier et pose une date au clic', () => {
    const onChange = jest.fn();
    render(
      <ThemeProvider><DateField value="2026-07-09" onChange={onChange} ariaLabel="Date de début" /></ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    fireEvent.click(screen.getByLabelText('15/07/2026'));
    expect(onChange).toHaveBeenLastCalledWith('2026-07-15');
  });

  it('Échap ferme le calendrier SANS fermer le dialogue hôte (pas de garde d’abandon déclenchée à tort)', () => {
    const onClose = jest.fn();
    render(
      <ThemeProvider>
        <DialogShell title="Test" onClose={onClose}>
          <DateField value="2026-07-09" onChange={jest.fn()} ariaLabel="Date de début" />
        </DialogShell>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    expect(screen.getByRole('dialog', { name: 'Choisir une date' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Choisir une date' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('le popup porte Z.popover, pas Z.menu (régression : SheetShell est à Z=120, au-dessus de Z.menu=110)', () => {
    render(
      <ThemeProvider><DateField value="2026-07-09" onChange={jest.fn()} ariaLabel="Date de début" /></ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    const panel = screen.getByRole('dialog', { name: 'Choisir une date' });
    expect(panel).toHaveStyle({ zIndex: 130 });
  });

  it('min désactive les jours antérieurs (clic sans effet) et laisse les jours à partir de min cliquables', () => {
    const onChange = jest.fn();
    // value dans le mois de vue voulu : sans elle la vue initiale part de `todayKey()` (le jour
    // réel du run), pas de juillet 2026.
    render(
      <ThemeProvider><DateField value="2026-07-20" onChange={onChange} ariaLabel="Date de début" min="2026-07-15" /></ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    fireEvent.click(screen.getByLabelText('09/07/2026'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('15/07/2026'));
    expect(onChange).toHaveBeenLastCalledWith('2026-07-15');
  });

  it('« Aujourd’hui » est désactivé quand le jour courant est avant min', () => {
    const onChange = jest.fn();
    const farFuture = '2099-01-01';
    render(
      <ThemeProvider><DateField value="" onChange={onChange} ariaLabel="Date de début" min={farFuture} /></ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    const todayBtn = screen.getByRole('button', { name: /aujourd.hui/i });
    expect(todayBtn).toBeDisabled();
    fireEvent.click(todayBtn);
    expect(onChange).not.toHaveBeenCalled();
  });
});
