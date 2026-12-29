import { render, screen, fireEvent } from '@testing-library/react';
import { PaymentsLedger, LEDGER_VISIBLE } from '../../../components/admin/PaymentsLedger';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { Payment, ParticipantBill } from '../../../lib/api';

/**
 * La liste « Encaissements » d'une réservation : rendu unique de la page Caisse et de la modale
 * du Planning. Ce qu'on garde ici : le repli des vieilles lignes (une résa dont la couverture
 * d'abonnement avait été reposée 27 fois n'affiche pas 27 rangées), et le total NET.
 */

const PAY = (over: Partial<Payment> = {}): Payment => ({
  id: 'pay-1', amount: '10.00', method: 'CASH', participantId: null,
  payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null,
  refundedAmount: '0.00', createdAt: '2026-06-22T16:05:00.000Z', ...over,
});

const many = (n: number): Payment[] =>
  Array.from({ length: n }, (_, i) => PAY({ id: `pay-${i}`, amount: '10.00' }));

function renderLedger(payments: Payment[], participants: ParticipantBill[] = [], props: Record<string, unknown> = {}) {
  render(
    <ThemeProvider>
      <PaymentsLedger payments={payments} participants={participants} tz="Europe/Paris"
        onReceipt={jest.fn()} {...props} />
    </ThemeProvider>,
  );
}

const receipts = () => screen.queryAllByRole('button', { name: 'Reçu' });
/** Le total coiffe la liste : « Total 60 € ». Espace insécable normalisé pour l'assertion. */
const total = () => screen.getByText('Total').textContent!.replace(/ | /g, ' ');

it('ne rend rien quand la réservation n’a aucun encaissement', () => {
  const { container } = render(
    <ThemeProvider>
      <PaymentsLedger payments={[]} participants={[]} tz="Europe/Paris" onReceipt={jest.fn()} />
    </ThemeProvider>,
  );
  expect(container).toBeEmptyDOMElement();
});

it('le cas ordinaire — une ligne par joueur — n’est pas replié', () => {
  renderLedger(many(LEDGER_VISIBLE));
  expect(receipts()).toHaveLength(LEDGER_VISIBLE);
  expect(screen.queryByText(/encaissements précédents/)).not.toBeInTheDocument();
});

it('au-delà, seules les dernières lignes restent affichées', () => {
  renderLedger(many(27));
  expect(receipts()).toHaveLength(LEDGER_VISIBLE);
  expect(screen.getByText(`Voir les ${27 - LEDGER_VISIBLE} encaissements précédents`)).toBeInTheDocument();
});

it('le repli porte son sous-total, et se déplie', () => {
  renderLedger(many(6));                       // 6 × 10 € = 60 €, dont 2 repliées = 20 €
  expect(total()).toBe('Total 60 €');       // NET, sur TOUTES les lignes — replier n’efface rien
  const fold = screen.getByRole('button', { name: /encaissements précédents/ });
  expect(fold).toHaveTextContent('20 €');   // visibles + repliées = le total

  fireEvent.click(fold);
  expect(receipts()).toHaveLength(6);
  expect(screen.queryByText(/encaissements précédents/)).not.toBeInTheDocument();
});

it('une ligne remboursée se voit, et sort du total', () => {
  renderLedger([
    PAY({ id: 'a', amount: '10.00' }),
    PAY({ id: 'b', amount: '10.00', refundedAmount: '10.00' }),
  ]);
  expect(total()).toBe('Total 10 €');       // et non 20 € : le brut n’est pas ce qu’on a encaissé
  expect(screen.getByText(/remboursé/)).toBeInTheDocument();
});

it('« annuler » n’est offert que là où l’appelant le branche (modale du planning)', () => {
  const onCancel = jest.fn();
  renderLedger([PAY()]);
  expect(screen.queryByRole('button', { name: 'annuler' })).not.toBeInTheDocument();

  screen.getByText('Total');   // ancre : la première liste est bien montée
  render(
    <ThemeProvider>
      <PaymentsLedger payments={[PAY({ id: 'z' })]} participants={[]} tz="Europe/Paris"
        onReceipt={jest.fn()} onCancel={onCancel} />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'annuler' }));
  expect(onCancel).toHaveBeenCalledWith(expect.objectContaining({ id: 'z' }));
});

it('une ligne sans joueur inscrit dit la place payée (« Joueur 3 »), plus « Réservation »', () => {
  renderLedger([PAY({ id: 'a', method: 'CARD', payerName: 'Joueur 3' })]);
  expect(screen.getByText('Joueur 3')).toBeInTheDocument();
  expect(screen.queryByText('Réservation')).toBeNull();
});
