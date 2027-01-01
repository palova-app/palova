import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CancelSubscriptionPanel } from '../../../components/profile/CancelSubscriptionPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import type { Subscription } from '@/lib/api';

const SUB = {
  id: 's1', planId: 'p1', status: 'ACTIVE',
  startedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-08-01T00:00:00.000Z',
  periodPriceSnapshot: '30', billingMode: 'RECURRING', periodMonths: 1,
  commitmentEndsAt: null, cancelAt: null, freeExitSince: null,
  cancelFloor: '2026-07-01T00:00:00.000Z',
  sportKeys: ['padel'], offPeakOnly: false, benefit: 'INCLUDED',
  discountPercent: null, dailyCap: null, weeklyCap: null,
  plan: { name: 'Padel illimité' },
} as Subscription;

const wrap = (sub: Subscription, onCancel = jest.fn().mockResolvedValue(undefined)) => {
  render(<ThemeProvider><CancelSubscriptionPanel sub={sub} onCancel={onCancel} /></ThemeProvider>);
  return onCancel;
};

it('arrête en trois interactions : ouvrir, choisir, confirmer', async () => {
  const onCancel = wrap(SUB);
  fireEvent.click(screen.getByRole('button', { name: /Arrêter mon abonnement/i }));
  fireEvent.click(screen.getByRole('radio', { name: /fin de la période en cours/i }));
  fireEvent.click(screen.getByRole('button', { name: /Confirmer l’arrêt/i }));
  await waitFor(() => expect(onCancel).toHaveBeenCalledWith('2026-08-01T00:00:00.000Z'));
});

it('explique l’engagement sans jamais cacher la sortie', () => {
  // Le bouton n'est pas masqué sous engagement : on explique la borne, on ne dissimule pas
  // la possibilité d'arrêter (art. L215-1-1 — la résiliation en ligne doit rester simple).
  wrap({ ...SUB, commitmentEndsAt: '2099-01-01T00:00:00.000Z', cancelFloor: '2099-01-01T00:00:00.000Z' });
  fireEvent.click(screen.getByRole('button', { name: /Arrêter mon abonnement/i }));
  expect(screen.getByText(/engagé jusqu’au 1 janvier 2099/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Confirmer l’arrêt/i })).toBeEnabled();
});

it('la sortie libre annonce un arrêt sans frais', () => {
  wrap({
    ...SUB, commitmentEndsAt: '2099-01-01T00:00:00.000Z',
    freeExitSince: '2026-06-01T00:00:00.000Z', cancelFloor: '2026-07-01T00:00:00.000Z',
  });
  fireEvent.click(screen.getByRole('button', { name: /Arrêter mon abonnement/i }));
  expect(screen.getByText(/quand vous le souhaitez, sans frais/i)).toBeInTheDocument();
  expect(screen.queryByText(/engagé jusqu’au/i)).not.toBeInTheDocument();
});

it('propose « dès que possible » quand cette date diffère de la fin de période', async () => {
  const onCancel = wrap(SUB);
  fireEvent.click(screen.getByRole('button', { name: /Arrêter mon abonnement/i }));
  fireEvent.click(screen.getByRole('radio', { name: /Dès que possible/i }));
  fireEvent.click(screen.getByRole('button', { name: /Confirmer l’arrêt/i }));
  await waitFor(() => expect(onCancel).toHaveBeenCalledWith('2026-07-01T00:00:00.000Z'));
});

it('un arrêt déjà programmé remplace le bouton par sa date', () => {
  wrap({ ...SUB, cancelAt: '2026-08-01T00:00:00.000Z' });
  expect(screen.getByText(/prendra fin le 1 août 2026/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Arrêter mon abonnement/i })).not.toBeInTheDocument();
});

it('un refus du serveur est traduit en clair, sans jargon', async () => {
  const onCancel = jest.fn().mockRejectedValue(new Error('COMMITMENT_NOT_ENDED'));
  wrap(SUB, onCancel);
  fireEvent.click(screen.getByRole('button', { name: /Arrêter mon abonnement/i }));
  fireEvent.click(screen.getByRole('button', { name: /Confirmer l’arrêt/i }));
  await waitFor(() => expect(screen.getByText(/contactez le club/i)).toBeInTheDocument());
  expect(screen.queryByText(/COMMITMENT_NOT_ENDED/)).not.toBeInTheDocument();
});
