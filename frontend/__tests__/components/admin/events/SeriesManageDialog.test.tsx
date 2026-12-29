import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { SeriesManageDialog } from '../../../../components/admin/events/SeriesManageDialog';
import type { ExclusionPeriod } from '../../../../lib/api';

function renderDialog(
  excludedDates: ExclusionPeriod[] = [],
  onExtend = jest.fn(),
  onCancelSeries = jest.fn(),
  onExcludePeriod = jest.fn(),
  onClose = jest.fn(),
  excludedDatesReady = true,
  excludedDatesError = false,
) {
  return {
    onExtend, onCancelSeries, onExcludePeriod, onClose,
    ...render(
      <ThemeProvider>
        <SeriesManageDialog
          excludedDates={excludedDates}
          excludedDatesReady={excludedDatesReady}
          excludedDatesError={excludedDatesError}
          onExtend={onExtend}
          onCancelSeries={onCancelSeries}
          onExcludePeriod={onExcludePeriod}
          onClose={onClose}
        />
      </ThemeProvider>,
    ),
  };
}

it('affiche le titre et les trois actions', () => {
  renderDialog();
  expect(screen.getByText(/Gérer la série/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Prolonger/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Annuler la série/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Exclure$/i })).toBeInTheDocument();
});

it('« Annuler la série » ouvre une confirmation explicite avant d\'appeler onCancelSeries', () => {
  const { onCancelSeries } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: /Annuler la série/i }));
  expect(onCancelSeries).not.toHaveBeenCalled();
  expect(screen.getByText(/inscrits.*notifi/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Confirmer$/i }));
  expect(onCancelSeries).toHaveBeenCalled();
});

it('fermer appelle onClose', () => {
  const { onClose } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: /Fermer|×/i }));
  expect(onClose).toHaveBeenCalled();
});

it('sans période exclue, affiche "Aucune"', () => {
  renderDialog([]);
  expect(screen.getByText('Aucune')).toBeInTheDocument();
});

it('affiche les périodes déjà exclues en chips', () => {
  renderDialog([{ start: '2026-12-20', end: '2027-01-05' }]);
  expect(screen.getByText('20/12/2026 → 05/01/2027')).toBeInTheDocument();
});

it('« Exclure » appelle onExcludePeriod avec la période saisie', () => {
  const { onExcludePeriod } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: /Début de la période à exclure/i }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: /^Exclure$/i }));
  expect(onExcludePeriod).toHaveBeenCalledWith({ start: expect.any(String), end: expect.any(String) });
});

it('avec des périodes déjà exclues, saisir une date de fin affiche l\'avertissement de réapplication', () => {
  renderDialog([{ start: '2026-12-20', end: '2027-01-05' }]);
  fireEvent.click(screen.getByRole('button', { name: /Nouvelle date de fin/i }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  expect(screen.getByText(/Sera aussi exclu sur la période prolongée/i)).toBeInTheDocument();
});

it('« Prolonger » est désactivé tant que les périodes exclues ne sont pas chargées', () => {
  renderDialog([], jest.fn(), jest.fn(), jest.fn(), jest.fn(), false);
  fireEvent.click(screen.getByRole('button', { name: /Nouvelle date de fin/i }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  expect(screen.getByRole('button', { name: /^Prolonger$/i })).toBeDisabled();
});

it('affiche un avertissement et désactive « Prolonger » si le chargement des exclusions a échoué', () => {
  renderDialog([], jest.fn(), jest.fn(), jest.fn(), jest.fn(), false, true);
  expect(screen.getByText(/Impossible de vérifier les périodes déjà exclues/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Prolonger$/i })).toBeDisabled();
});
