import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { PromotionForm } from '../../../../components/admin/promotions/PromotionForm';

const COURTS = [{ id: 'c1', name: 'Court 1' }] as any;

function renderForm(overrides: Partial<React.ComponentProps<typeof PromotionForm>> = {}) {
  const onClose = jest.fn();
  const onSubmit = jest.fn();
  render(
    <ThemeProvider>
      <PromotionForm
        open
        courts={COURTS}
        busy={false}
        error={null}
        onClose={onClose}
        onSubmit={onSubmit}
        {...overrides}
      />
    </ThemeProvider>,
  );
  return { onClose, onSubmit };
}

// Le formulaire désactivait déjà le bouton sur un nom/dates vides, mais sans un mot pour dire
// pourquoi — l'admin voyait juste un bouton mort. `invalidHint` couvrait déjà les autres cas
// (dates inversées, pourcentage hors bornes...), il manquait juste ces deux-là.
describe('PromotionForm — messages explicites avant envoi', () => {
  it('nom vide : le message le dit, le bouton reste désactivé', () => {
    renderForm();
    expect(screen.getByText('Indiquez un nom.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer la promotion' })).toBeDisabled();
  });

  it('nom rempli mais pas de période : le message le dit', () => {
    renderForm();
    fireEvent.change(screen.getByPlaceholderText(/Promo d'été/), { target: { value: 'Promo test' } });
    expect(screen.getByText('Choisissez une période (début et fin).')).toBeInTheDocument();
  });

  it('tout rempli : plus de message, bouton actif', () => {
    renderForm();
    fireEvent.change(screen.getByPlaceholderText(/Promo d'été/), { target: { value: 'Promo test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Date de fin' }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer la promotion' })).not.toBeDisabled();
  });
});
