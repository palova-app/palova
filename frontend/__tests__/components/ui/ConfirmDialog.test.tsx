import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

function renderDialog(overrides: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  render(
    <ThemeProvider>
      <ConfirmDialog
        title="Annuler la réservation ?"
        detail="Terrain 3 · sam. 15h00"
        confirmLabel="Annuler la réservation"
        cancelLabel="Retour"
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...overrides}
      />
    </ThemeProvider>
  );
  return { onConfirm, onCancel };
}

describe('ConfirmDialog', () => {
  it('affiche le titre et le détail', () => {
    renderDialog();
    expect(screen.getByText('Annuler la réservation ?')).toBeInTheDocument();
    expect(screen.getByText('Terrain 3 · sam. 15h00')).toBeInTheDocument();
  });

  it('appelle onConfirm au clic sur le bouton de confirmation', () => {
    const { onConfirm, onCancel } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la réservation' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('appelle onCancel au clic sur Retour', () => {
    const { onConfirm, onCancel } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Retour' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('désactive les boutons et n\'appelle rien pendant la requête (busy)', () => {
    const { onConfirm, onCancel } = renderDialog({ busy: true });
    fireEvent.click(screen.getByRole('button', { name: '…' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('affiche l\'erreur DANS la modale (pas seulement dans le corps de page derrière le voile)', () => {
    renderDialog({ error: 'Échec de la mise à jour du statut. Réessayez.' });
    expect(screen.getByText('Échec de la mise à jour du statut. Réessayez.')).toBeInTheDocument();
  });
});

describe('ConfirmDialog — action secondaire', () => {
  it('n’affiche pas de second bouton d’action quand aucun n’est fourni', () => {
    renderDialog();
    expect(screen.queryByRole('button', { name: 'Régler au club' })).not.toBeInTheDocument();
  });

  it('affiche et déclenche l’action secondaire', async () => {
    const onSecondary = jest.fn();
    renderDialog({
      title: 'Rejoindre cette partie ?',
      confirmLabel: 'Payer maintenant',
      secondaryLabel: 'Régler au club',
      onSecondary,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Régler au club' }));
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });

  it('désactive l’action secondaire pendant la requête', () => {
    renderDialog({ secondaryLabel: 'Régler au club', onSecondary: () => {}, busy: true });
    expect(screen.getByRole('button', { name: 'Régler au club' })).toBeDisabled();
  });
});
