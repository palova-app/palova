import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StripePaymentStep from '@/components/booking/StripePaymentStep';

const mockConfirmPayment = jest.fn();
const mockConfirmSetup = jest.fn();
let mockLastElementsOptions: any = null;

jest.mock('@/components/ui/atoms', () => ({
  Btn: ({ onClick, children, disabled, variant }: any) => (
    <button onClick={onClick} disabled={disabled}>{children}</button>
  ),
}));

jest.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children, options }: any) => { mockLastElementsOptions = options; return <div>{children}</div>; },
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => ({ confirmPayment: mockConfirmPayment, confirmSetup: mockConfirmSetup }),
  useElements: () => ({}),
}));

jest.mock('@/lib/caisse/stripe', () => ({
  getStripe: jest.fn().mockResolvedValue(null),
}));

// StripePaymentStep no longer calls api directly — mocked for safety (assetUrl per repo convention).
jest.mock('@/lib/api', () => ({
  api: {
    assetUrl: (path: string) => path,
  },
}));

beforeEach(() => { jest.clearAllMocks(); mockLastElementsOptions = null; });

const defaultProps = {
  type: 'payment' as const,
  amountLabel: '25,00 €',
  createIntent: jest.fn().mockResolvedValue({ clientSecret: 'pi_test_secret', stripeAccountId: null }),
  confirm: jest.fn().mockResolvedValue(undefined),
  onSuccess: jest.fn(),
  onCancel: jest.fn(),
};

describe('StripePaymentStep', () => {
  it('affiche le Payment Element et le montant', async () => {
    render(<StripePaymentStep {...defaultProps} />);
    await waitFor(() => expect(screen.getByTestId('payment-element')).toBeInTheDocument());
    expect(screen.getAllByText(/25,00/).length).toBeGreaterThan(0);
  });

  it('frais de réservation en ligne : affiche le TOTAL débité et la mention', async () => {
    const createIntent = jest.fn().mockResolvedValue({
      clientSecret: 'pi_test_secret', stripeAccountId: null, platformFeeCents: 40, totalCents: 2540,
    });
    render(<StripePaymentStep {...defaultProps} createIntent={createIntent} />);
    await waitFor(() => expect(screen.getByTestId('payment-element')).toBeInTheDocument());
    expect(screen.getByText('Prix du club')).toBeInTheDocument();
    expect(screen.getByText('25,00 €')).toBeInTheDocument();
    expect(screen.getByText('+ 0,40 €')).toBeInTheDocument();
    expect(screen.getByText('25,40 €')).toBeInTheDocument();
    expect(screen.getByText('Payer 25,40 €')).toBeInTheDocument();
    expect(screen.getByText(/ne sont pas remboursés si vous annulez/)).toBeInTheDocument();
  });

  it('sans frais : affichage inchangé, aucune mention', async () => {
    render(<StripePaymentStep {...defaultProps} />);
    await waitFor(() => expect(screen.getByTestId('payment-element')).toBeInTheDocument());
    expect(screen.getByText('Montant : 25,00 €')).toBeInTheDocument();
    expect(screen.queryByText(/frais de réservation en ligne/)).toBeNull();
  });

  it('appelle confirm puis onSuccess après un paiement réussi', async () => {
    mockConfirmPayment.mockResolvedValue({ paymentIntent: { status: 'succeeded', id: 'pi_abc' }, error: null });
    const confirm = jest.fn().mockResolvedValue(undefined);

    render(<StripePaymentStep {...defaultProps} confirm={confirm} />);
    await waitFor(() => screen.getByText(/Payer/));
    fireEvent.click(screen.getByText(/Payer/));

    await waitFor(() => expect(defaultProps.onSuccess).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith({
      stripePaymentIntentId: 'pi_abc',
      stripeSetupIntentId: undefined,
    });
  });

  it('affiche une erreur si confirmPayment retourne une erreur', async () => {
    mockConfirmPayment.mockResolvedValue({ error: { message: 'Votre carte a été refusée' } });

    render(<StripePaymentStep {...defaultProps} />);
    await waitFor(() => screen.getByText(/Payer/));
    fireEvent.click(screen.getByText(/Payer/));

    await waitFor(() => expect(screen.getByText(/refusée/)).toBeInTheDocument());
    expect(defaultProps.onSuccess).not.toHaveBeenCalled();
  });

  it('affiche "Enregistrer ma carte" en mode setup', async () => {
    const setupProps = {
      ...defaultProps,
      type: 'setup' as const,
      createIntent: jest.fn().mockResolvedValue({ clientSecret: 'seti_secret', stripeAccountId: null }),
    };
    render(<StripePaymentStep {...setupProps} />);
    await waitFor(() => screen.getByText(/Enregistrer/));
    expect(screen.getByText(/Enregistrer ma carte/)).toBeInTheDocument();
  });

  it('recrée l\'intent quand le type change (setup → payment) — pas de confirmPayment sur un SetupIntent', async () => {
    const createIntent = jest.fn()
      .mockResolvedValueOnce({ clientSecret: 'seti_secret', stripeAccountId: null })
      .mockResolvedValueOnce({ clientSecret: 'pi_secret', stripeAccountId: null });

    const { rerender } = render(<StripePaymentStep {...defaultProps} type="setup" createIntent={createIntent} />);
    await waitFor(() => screen.getByText(/Enregistrer ma carte/));
    expect(createIntent).toHaveBeenCalledTimes(1);
    expect(mockLastElementsOptions.clientSecret).toBe('seti_secret');

    rerender(<StripePaymentStep {...defaultProps} type="payment" createIntent={createIntent} />);
    await waitFor(() => expect(createIntent).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockLastElementsOptions.clientSecret).toBe('pi_secret'));
    expect(screen.getByText(/Payer/)).toBeInTheDocument();
  });

  it('appelle onCancel au clic Annuler', async () => {
    render(<StripePaymentStep {...defaultProps} />);
    fireEvent.click(screen.getByText(/Annuler/));
    expect(defaultProps.onCancel).toHaveBeenCalled();
  });

  it('passe customerSessionClientSecret aux options Elements quand fourni', async () => {
    const props = {
      ...defaultProps,
      createIntent: jest.fn().mockResolvedValue({
        clientSecret: 'pi_test_secret', stripeAccountId: null, customerSessionClientSecret: 'cuss_x',
      }),
    };
    render(<StripePaymentStep {...props} />);
    await waitFor(() => expect(screen.getByTestId('payment-element')).toBeInTheDocument());
    expect(mockLastElementsOptions.customerSessionClientSecret).toBe('cuss_x');
  });

  it('omet customerSessionClientSecret des options quand null', async () => {
    render(<StripePaymentStep {...defaultProps} />);
    await waitFor(() => expect(screen.getByTestId('payment-element')).toBeInTheDocument());
    expect(mockLastElementsOptions.customerSessionClientSecret).toBeUndefined();
  });
});


it('reprend la confirmation serveur apres une coupure sans reconfirmer Stripe', async () => {
  mockConfirmPayment.mockResolvedValue({ paymentIntent: { status: 'succeeded', id: 'pi_recovery' }, error: null });
  const confirm = jest.fn().mockRejectedValueOnce(new Error('Connexion interrompue')).mockResolvedValue(undefined);
  const beforeSubmit = jest.fn().mockResolvedValue(undefined);
  const onSuccess = jest.fn();
  render(<StripePaymentStep {...defaultProps} confirm={confirm} beforeSubmit={beforeSubmit} onSuccess={onSuccess} />);
  fireEvent.click(await screen.findByRole('button', { name: /Payer/ }));
  await screen.findByText('Connexion interrompue');
  fireEvent.click(screen.getByRole('button', { name: /Payer|Réessayer/ }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenLastCalledWith({ stripePaymentIntentId: 'pi_recovery', stripeSetupIntentId: undefined });
  expect(mockConfirmPayment).toHaveBeenCalledTimes(1);
  expect(beforeSubmit).toHaveBeenCalledTimes(1);
});
