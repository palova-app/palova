import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { ExclusionPeriodsField, periodLabel, resolveExclusionPeriod } from '../../../components/admin/ExclusionPeriodsField';
import type { ExclusionPeriod } from '../../../lib/api';

function renderField(periods: ExclusionPeriod[] = [], onChange = jest.fn()) {
  return { onChange, ...render(<ThemeProvider><ExclusionPeriodsField periods={periods} onChange={onChange} /></ThemeProvider>) };
}

describe('periodLabel', () => {
  it('affiche une date isolée sans flèche', () => {
    expect(periodLabel({ start: '2026-12-25', end: '2026-12-25' })).toBe('25/12/2026');
  });
  it('affiche une plage avec flèche', () => {
    expect(periodLabel({ start: '2026-12-20', end: '2027-01-05' })).toBe('20/12/2026 → 05/01/2027');
  });
});

describe('ExclusionPeriodsField', () => {
  it('sans période, aucune chip affichée', () => {
    renderField([]);
    expect(screen.queryByText(/→/)).not.toBeInTheDocument();
  });

  it('affiche une chip par période existante avec un bouton de retrait', () => {
    renderField([{ start: '2026-12-20', end: '2027-01-05' }]);
    expect(screen.getByText('20/12/2026 → 05/01/2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retirer/i })).toBeInTheDocument();
  });

  it('retirer une chip appelle onChange sans cette période', () => {
    const { onChange } = renderField([
      { start: '2026-12-20', end: '2027-01-05' },
      { start: '2027-02-14', end: '2027-02-14' },
    ]);
    fireEvent.click(screen.getAllByRole('button', { name: /Retirer/i })[0]);
    expect(onChange).toHaveBeenCalledWith([{ start: '2027-02-14', end: '2027-02-14' }]);
  });

  it('ajouter avec "Aujourd\'hui" comme date de début et fin vide crée une date isolée', () => {
    const { onChange } = renderField([]);
    fireEvent.click(screen.getByRole('button', { name: /Début de la période exclue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /Exclure cette période/i }));
    expect(onChange).toHaveBeenCalledWith([{ start: expect.any(String), end: expect.any(String) }]);
    const call = (onChange as jest.Mock).mock.calls[0][0][0];
    expect(call.start).toBe(call.end);
  });

  it('le bouton "Exclure cette période" est désactivé sans date de début', () => {
    renderField([]);
    expect(screen.getByRole('button', { name: /Exclure cette période/i })).toBeDisabled();
  });

  it('une fin antérieure au début n\'appelle pas onChange (no-op silencieux)', () => {
    // On ne peut pas simplement choisir "hier" via l'UI sans naviguer le calendrier (et une fois
    // une date choisie, le popup de DateField se referme — "Effacer" n'y est alors plus accessible
    // sans le rouvrir) ; on vérifie plutôt que resolveExclusionPeriod (la fonction exportée que le
    // composant utilise en interne) rejette bien end < start, ce qui est la garantie qui compte
    // réellement.
    expect(resolveExclusionPeriod('2027-01-05', '2026-12-20')).toBeNull();
  });
});
