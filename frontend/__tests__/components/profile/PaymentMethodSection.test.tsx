import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PaymentMethodSection } from '@/components/profile/PaymentMethodSection';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: { surface: '#fff', surface2: '#eee', line: '#ddd', lineStrong: '#bbb', text: '#000', textMute: '#555', textFaint: '#999', fontUI: 'ui', fontDisplay: 'd', accent: '#06c', onAccent: '#fff', bgElev: '#fff', danger: '#b23c17' } }),
}));
jest.mock('@/lib/api', () => ({
  api: {
    getMyPaymentMethod: jest.fn(),
    removeMyPaymentMethod: jest.fn(),
    createMyPaymentMethodSetup: jest.fn(),
    confirmMyPaymentMethod: jest.fn(),
  },
}));
// Stub porteur (même motif qu'OpenMatches.test.tsx) : ce fichier teste QUI propose quoi, pas
// le formulaire Stripe (StripePaymentStep.test.tsx). Le bouton permet de simuler le succès.
jest.mock('@/components/booking/StripePaymentStep', () => ({
  __esModule: true,
  default: ({ type, onSuccess }: { type: string; onSuccess: () => void }) => (
    <div data-testid="stripe-step" data-type={type}>
      <button onClick={onSuccess}>Simuler succès</button>
    </div>
  ),
}));
import { api } from '@/lib/api';

const RIEN = { recurringSubscriptions: 0, fingerprintRequired: false };
const carte = (over = {}) => ({ brand: 'visa', last4: '4242', expMonth: 4, expYear: 2099, blocking: RIEN, ...over });

beforeEach(() => jest.clearAllMocks());

it('affiche la carte puis la retire', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(carte());
  (api.removeMyPaymentMethod as jest.Mock).mockResolvedValue({ ok: true });
  render(<PaymentMethodSection slug="demo" token="t" />);
  expect(await screen.findByText(/Visa •••• 4242/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /^Retirer$/i }));
  fireEvent.click(screen.getByRole('button', { name: /Retirer ma carte/i }));
  await waitFor(() => expect(api.removeMyPaymentMethod).toHaveBeenCalledWith('demo', 't'));
});

it('état vide si pas de carte', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(null);
  render(<PaymentMethodSection slug="demo" token="t" />);
  expect(await screen.findByText(/Aucune carte/i)).toBeInTheDocument();
});

it('ajoute une carte depuis l’état vide, puis relit la carte enregistrée', async () => {
  (api.getMyPaymentMethod as jest.Mock)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(carte());
  (api.confirmMyPaymentMethod as jest.Mock).mockResolvedValue({ ok: true });
  render(<PaymentMethodSection slug="demo" token="t" />);

  fireEvent.click(await screen.findByRole('button', { name: /Ajouter une carte/i }));
  const step = await screen.findByTestId('stripe-step');
  expect(step).toHaveAttribute('data-type', 'setup');

  fireEvent.click(screen.getByRole('button', { name: /Simuler succès/i }));
  // La feuille se ferme ET la ligne se rafraîchit — sans le refetch, l'écran resterait vide
  // alors que la carte est enregistrée.
  expect(await screen.findByText(/Visa •••• 4242/)).toBeInTheDocument();
  expect(screen.queryByTestId('stripe-step')).not.toBeInTheDocument();
});

it('remplace une carte existante', async () => {
  (api.getMyPaymentMethod as jest.Mock)
    .mockResolvedValueOnce(carte())
    .mockResolvedValueOnce(carte({ last4: '1111' }));
  render(<PaymentMethodSection slug="demo" token="t" />);
  await screen.findByText(/Visa •••• 4242/);

  fireEvent.click(screen.getByRole('button', { name: /Remplacer/i }));
  await screen.findByTestId('stripe-step');
  fireEvent.click(screen.getByRole('button', { name: /Simuler succès/i }));

  expect(await screen.findByText(/Visa •••• 1111/)).toBeInTheDocument();
});

it('prévient que le retrait casserait l’abonnement reconduit', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(
    carte({ blocking: { recurringSubscriptions: 1, fingerprintRequired: false } }));
  render(<PaymentMethodSection slug="demo" token="t" />);
  await screen.findByText(/Visa •••• 4242/);

  fireEvent.click(screen.getByRole('button', { name: /^Retirer$/i }));
  expect(await screen.findByText(/abonnement reconduit sera en échec de paiement/i)).toBeInTheDocument();
});

it('accorde au pluriel quand plusieurs abonnements sont en jeu', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(
    carte({ blocking: { recurringSubscriptions: 3, fingerprintRequired: false } }));
  render(<PaymentMethodSection slug="demo" token="t" />);
  await screen.findByText(/Visa •••• 4242/);

  fireEvent.click(screen.getByRole('button', { name: /^Retirer$/i }));
  expect(await screen.findByText(/Vos 3 abonnements reconduits seront/i)).toBeInTheDocument();
});

it('prévient que l’empreinte sera redemandée à la prochaine réservation', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(
    carte({ blocking: { recurringSubscriptions: 0, fingerprintRequired: true } }));
  render(<PaymentMethodSection slug="demo" token="t" />);
  await screen.findByText(/Visa •••• 4242/);

  fireEvent.click(screen.getByRole('button', { name: /^Retirer$/i }));
  expect(await screen.findByText(/enregistrer une carte pour votre prochaine réservation/i)).toBeInTheDocument();
});

// ⚠️ Ça prévient, ça ne bloque JAMAIS : c'est sa carte.
it('le retrait reste possible malgré l’avertissement', async () => {
  (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(
    carte({ blocking: { recurringSubscriptions: 2, fingerprintRequired: true } }));
  (api.removeMyPaymentMethod as jest.Mock).mockResolvedValue({ ok: true });
  render(<PaymentMethodSection slug="demo" token="t" />);
  await screen.findByText(/Visa •••• 4242/);

  fireEvent.click(screen.getByRole('button', { name: /^Retirer$/i }));
  const valider = await screen.findByRole('button', { name: /Retirer ma carte/i });
  expect(valider).not.toBeDisabled();
  fireEvent.click(valider);
  await waitFor(() => expect(api.removeMyPaymentMethod).toHaveBeenCalledWith('demo', 't'));
});

describe('pastille « Expirée »', () => {
  // ⚠️ Regex exacte : la phrase d'aide dit elle aussi « ... est expirée : ... », un /Expirée/i
  // large matcherait donc DEUX nœuds (pastille + phrase) et findByText échouerait à tort.
  it('marque une carte périmée et invite à la remplacer', async () => {
    (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(carte({ expMonth: 1, expYear: 2020 }));
    render(<PaymentMethodSection slug="demo" token="t" />);
    expect(await screen.findByText(/^Expirée$/i)).toBeInTheDocument();
  });

  it('aucune pastille sur une carte valide', async () => {
    (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(carte());
    render(<PaymentMethodSection slug="demo" token="t" />);
    await screen.findByText(/Visa •••• 4242/);
    expect(screen.queryByText(/^Expirée$/i)).not.toBeInTheDocument();
  });

  // Carte « legacy » sans détails : on n'affirme rien qu'on ne sait pas.
  it('aucune pastille quand les détails manquent', async () => {
    (api.getMyPaymentMethod as jest.Mock).mockResolvedValue(
      carte({ brand: null, last4: null, expMonth: null, expYear: null }));
    render(<PaymentMethodSection slug="demo" token="t" />);
    await screen.findByText(/Carte enregistrée/);
    expect(screen.queryByText(/^Expirée$/i)).not.toBeInTheDocument();
  });
});
