import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { PackageBalanceDialog } from '../../../../components/admin/members/PackageBalanceDialog';
import { api } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({
  api: { adminRechargePackage: jest.fn(), adminAdjustPackage: jest.fn() },
}));

const BAL = { id: 'pk1', kind: 'ENTRIES' as const, name: 'Carnet 10', creditsRemaining: 3, amountRemaining: null, expiresAt: null };

function renderDialog(overrides: Partial<React.ComponentProps<typeof PackageBalanceDialog>> = {}) {
  const onClose = jest.fn();
  const onDone = jest.fn();
  render(
    <ThemeProvider>
      <PackageBalanceDialog clubId="c1" userId="u1" token="tok" mode="recharge" bal={BAL} onClose={onClose} onDone={onDone} {...overrides} />
    </ThemeProvider>,
  );
  return { onClose, onDone };
}

// Le backend (package.service.ts) exige un montant STRICTEMENT positif à la recharge (> 0),
// mais l'ancien `canSubmit` acceptait "0" (chaîne non vide = truthy) : un montant à 0 tapé par
// erreur passait le bouton actif puis retombait sur « Valeurs invalides. » côté serveur.
describe('PackageBalanceDialog — recharge, messages explicites', () => {
  it('champs vides : dit lequel remplir, bouton désactivé', () => {
    renderDialog();
    expect(screen.getByText('Indiquez le nombre d’entrées à ajouter.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeDisabled();
  });

  it('montant encaissé à 0 : refusé avant envoi, pas un appel API qui échoue', () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('Entrées à ajouter'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Montant encaissé (€)'), { target: { value: '0' } });
    expect(screen.getByText('Le montant encaissé doit être positif.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeDisabled();
  });

  it('valeurs valides : le bouton s’active et l’appel part', async () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('Entrées à ajouter'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Montant encaissé (€)'), { target: { value: '50' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(api.adminRechargePackage).toHaveBeenCalledWith(
      'c1', 'u1', 'pk1', expect.objectContaining({ addEntries: 5, price: 50 }), 'tok',
    ));
  });
});

describe('PackageBalanceDialog — correction, messages explicites', () => {
  it('0 entrée est une correction valide (remise à zéro), pas un champ manquant', () => {
    renderDialog({ mode: 'adjust' });
    fireEvent.change(screen.getByLabelText("Nouveau nombre d'entrées"), { target: { value: '0' } });
    expect(screen.queryByText(/entier ≥ 0/)).not.toBeInTheDocument();
    expect(screen.getByText('Indiquez le motif de la correction.')).toBeInTheDocument();
  });
});
