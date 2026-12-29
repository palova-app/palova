import { render, screen, fireEvent } from '@testing-library/react';
import { DayJournal } from '../../../../components/admin/ventes/DayJournal';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { CaissePayment, PaymentMethod } from '@/lib/api';

const pay = (over: Partial<CaissePayment>): CaissePayment => ({
  id: 'p1', amount: '25.00', method: 'CASH' as PaymentMethod, participantId: null,
  payerName: 'Karim B.', note: null, voucherRef: null, voucherIssuer: null, voucherStatus: null,
  createdAt: '2026-07-10T15:30:00.000Z', status: 'CAPTURED', refundedAmount: '0.00', receiptNo: null,
  reservation: { id: 'rv-1', startTime: '2026-07-10T15:00:00.000Z', endTime: '2026-07-10T16:00:00.000Z', resource: { name: 'Padel 1' }, user: { firstName: 'Karim', lastName: 'B.' } },
  memberPackage: null, ...over,
});
const sale = pay({ id: 'p2', amount: '90.00', method: 'CARD' as PaymentMethod, reservation: null,
  createdAt: '2026-07-10T16:00:00.000Z', // 18:00 Paris — distinct from the resa row so '17:30' is unique
  memberPackage: { id: 'mp', kind: 'ENTRIES', user: { firstName: 'Marie', lastName: 'Dupont' }, template: { name: 'Carnet 10' } } });

const base = {
  payments: [pay({}), sale], tz: 'Europe/Paris',
  totalsByMethod: { CASH: '25.00', CARD: '90.00' } as Record<string, string>,
  filter: 'all' as const, onFilter: jest.fn(), onReceipt: jest.fn(), onRefund: jest.fn(), busy: false,
};
const renderJ = (over = {}) => render(<ThemeProvider><DayJournal {...base} {...over} /></ThemeProvider>);

it('liste les encaissements avec heure locale et montant', () => {
  renderJ();
  expect(screen.getByText('17:30')).toBeInTheDocument();      // 15:30 UTC → 17:30 Paris
  expect(screen.getByText('90,00 €')).toBeInTheDocument();
});

it('filtre « Ventes » ne garde que les paiements sans réservation', () => {
  renderJ({ filter: 'sales' });
  expect(screen.getByText(/Marie Dupont/)).toBeInTheDocument();
  expect(screen.queryByText(/Padel 1/)).not.toBeInTheDocument();
});

it('filtre « Résas » ne garde que les paiements liés à une réservation', () => {
  renderJ({ filter: 'resa' });
  expect(screen.getByText(/Padel 1/)).toBeInTheDocument();
  expect(screen.queryByText(/Marie Dupont/)).not.toBeInTheDocument();
});

it('nomme l’acheteur et la formule d’un abonnement vendu', () => {
  renderJ({ payments: [pay({ id: 'p3', payerName: null, reservation: null,
    subscriptionSale: { id: 's1', user: { firstName: 'Léa', lastName: 'Roux' }, plan: { name: 'Heures creuses' } } })] });
  expect(screen.getByText(/Léa Roux · Heures creuses/)).toBeInTheDocument();
});

it('clic sur un onglet de filtre remonte onFilter', () => {
  const onFilter = jest.fn();
  renderJ({ onFilter });
  fireEvent.click(screen.getByRole('button', { name: 'Ventes' }));
  expect(onFilter).toHaveBeenCalledWith('sales');
});

it('carte « Compter la caisse » montre un chip par moyen d\'argent avec son total', () => {
  renderJ();
  expect(screen.getByText(/Espèces 25/)).toBeInTheDocument();
  expect(screen.getByText(/Carte 90/)).toBeInTheDocument();
});

it('libelle un paiement d\'inscription tournoi avec le capitaine et le nom du tournoi', () => {
  const tournamentPayment = pay({
    id: 'p3', amount: '20.00', method: 'ONLINE' as PaymentMethod, reservation: null, payerName: null,
    tournamentRegistration: { id: 'reg-1', captain: { firstName: 'Léa', lastName: 'Martin' }, tournament: { name: 'P250 Été' } },
  });
  renderJ({ payments: [tournamentPayment] });
  expect(screen.getByText('Léa Martin · P250 Été')).toBeInTheDocument();
  expect(screen.queryByText('Encaissement')).not.toBeInTheDocument();
});

it('libelle un paiement d\'inscription event avec le joueur et le nom de l\'event', () => {
  const eventPayment = pay({
    id: 'p4', amount: '15.00', method: 'ONLINE' as PaymentMethod, reservation: null, payerName: null,
    eventRegistration: { id: 'ereg-1', user: { firstName: 'Sam', lastName: 'Roux' }, event: { name: 'Soirée découverte' } },
  });
  renderJ({ payments: [eventPayment] });
  expect(screen.getByText('Sam Roux · Soirée découverte')).toBeInTheDocument();
});

describe('une couverture par abonnement n\'est pas un encaissement', () => {
  const cover = pay({ id: 'c1', amount: '5.00', method: 'SUBSCRIPTION' as PaymentMethod, createdAt: '2026-07-10T17:00:00.000Z' });

  it('elle se lit « Couvert par l\'abonnement », sans montant en gras ni reçu', () => {
    renderJ({ payments: [cover] });
    expect(screen.getByText("Couvert par l'abonnement")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reçu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rembourser' })).not.toBeInTheDocument();
  });

  it('elle s\'annule par « Annuler la couverture », qui passe par le même geste que le remboursement', () => {
    const onRefund = jest.fn();
    renderJ({ payments: [cover], onRefund });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la couverture' }));
    expect(onRefund).toHaveBeenCalledWith(cover);
  });

  it('un encaissement ordinaire garde son montant, « Rembourser » et « Reçu »', () => {
    renderJ({ payments: [pay({})] });
    expect(screen.getByText('25,00 €')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rembourser' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reçu' })).toBeInTheDocument();
  });
});
