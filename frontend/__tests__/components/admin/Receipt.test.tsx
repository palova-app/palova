import { render, screen } from '@testing-library/react';
import { Receipt } from '../../../components/admin/Receipt';
import type { CaissePayment, PaymentMethod } from '@/lib/api';

const pay = (over: Partial<CaissePayment>): CaissePayment => ({
  id: 'p1', amount: '25.00', method: 'CASH' as PaymentMethod, participantId: null,
  payerName: null, note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null,
  createdAt: '2026-07-10T15:30:00.000Z', status: 'CAPTURED', refundedAmount: '0.00', receiptNo: 42,
  reservation: null, memberPackage: null, ...over,
});

it('le reçu d\'un paiement d\'inscription tournoi nomme le tournoi, pas « Encaissement »', () => {
  const payment = pay({
    tournamentRegistration: { id: 'reg-1', captain: { firstName: 'Léa', lastName: 'Martin' }, tournament: { name: 'P250 Été' } },
  });
  render(<Receipt payment={payment} clubName="Padel Arena Paris" clubAddress="12 rue du Padel" />);
  expect(screen.getByText(/P250 Été/)).toBeInTheDocument();
  expect(screen.queryByText('Encaissement')).not.toBeInTheDocument();
});

it('le reçu d\'un paiement d\'inscription event nomme l\'event', () => {
  const payment = pay({
    eventRegistration: { id: 'ereg-1', user: { firstName: 'Sam', lastName: 'Roux' }, event: { name: 'Soirée découverte' } },
  });
  render(<Receipt payment={payment} clubName="Padel Arena Paris" clubAddress="12 rue du Padel" />);
  expect(screen.getByText(/Soirée découverte/)).toBeInTheDocument();
});
