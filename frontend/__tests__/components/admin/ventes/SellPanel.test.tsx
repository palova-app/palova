import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { SellPanel } from '../../../../components/admin/ventes/SellPanel';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { Member, PackageTemplate, SubscriptionPlan, MemberPackage } from '@/lib/api';

jest.mock('../../../../lib/api', () => ({ api: {}, assetUrl: (u: string | null) => u }));

const member: Member = { id: 'm1', userId: 'u1', firstName: 'Marie', lastName: 'Dupont', email: 'marie@x.fr' } as Member;
const templates: PackageTemplate[] = [
  { id: 't1', kind: 'ENTRIES', name: 'Carnet 10', price: '90.00', entriesCount: 10, isActive: true } as PackageTemplate,
];
const plans: SubscriptionPlan[] = [
  { id: 'pl1', name: 'Abo Or', periodPrice: '39.00', isActive: true } as SubscriptionPlan,
];

const base = {
  members: [member], templates, plans, buyer: member, buyerPackages: [] as MemberPackage[],
  busy: false, onPickBuyer: jest.fn(), onClear: jest.fn(), onCreate: jest.fn(), onSell: jest.fn(),
};
const renderPanel = (over = {}) => render(<ThemeProvider><SellPanel {...base} {...over} /></ThemeProvider>);

it('propose carnets ET abonnements dans le même panneau', () => {
  renderPanel();
  expect(screen.getByText(/Carnet 10/)).toBeInTheDocument();
  expect(screen.getByText(/Abo Or/)).toBeInTheDocument();
});

it('saison entamée : annonce le montant réellement encaissé, pas le prix de catalogue', () => {
  // Cas vécu : « Offre famille » à 190 € achetée le 27 septembre encaissait 175,97 € sous un
  // bouton qui disait 190 €. Le montant vient du serveur (`priceNow`).
  renderPanel({
    plans: [{ id: 'fam', name: 'Offre famille', periodPrice: '190.00', priceNow: '175.97', periodMonths: 12, billingMode: 'ONE_OFF', isActive: true } as SubscriptionPlan],
  });
  fireEvent.click(screen.getByText('Offre famille'));
  expect(screen.getByText(/au lieu de 190/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Encaisser 175,97/ })).toBeInTheDocument();
});

it('prix plein (pas de prorata) : aucune mention de saison entamée', () => {
  renderPanel({
    plans: [{ id: 'fam', name: 'Offre famille', periodPrice: '190.00', priceNow: '190.00', periodMonths: 12, billingMode: 'ONE_OFF', isActive: true } as SubscriptionPlan],
  });
  fireEvent.click(screen.getByText('Offre famille'));
  expect(screen.queryByText(/au lieu de/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Encaisser 190/ })).toBeInTheDocument();
});

it('masque les offres à reconduction automatique et dit pourquoi', () => {
  renderPanel({
    plans: [
      ...plans,
      { id: 'pl2', name: 'Abo mensuel', periodPrice: '30.00', periodMonths: 1, billingMode: 'RECURRING', isActive: true } as SubscriptionPlan,
    ],
  });
  expect(screen.queryByText(/Abo mensuel/)).not.toBeInTheDocument();
  expect(screen.getByText(/souscription en ligne uniquement/i)).toBeInTheDocument();
  // L'offre à paiement unique reste vendable : le masquage ne doit pas vider la caisse.
  expect(screen.getByText(/Abo Or/)).toBeInTheDocument();
});

it('un mode de facturation absent reste vendable au comptoir (repli sûr)', () => {
  // Un payload sans billingMode ne doit JAMAIS faire disparaître les offres : le serveur
  // reste le juge et refuse le reconduit de toute façon.
  renderPanel();
  expect(screen.getByText(/Abo Or/)).toBeInTheDocument();
  expect(screen.queryByText(/souscription en ligne uniquement/i)).not.toBeInTheDocument();
});

it('sélectionner une offre puis Encaisser remonte onSell avec la sélection', () => {
  const onSell = jest.fn();
  renderPanel({ onSell });
  fireEvent.click(screen.getByText(/Carnet 10/));
  fireEvent.click(screen.getByRole('button', { name: /Encaisser/ }));
  expect(onSell).toHaveBeenCalledWith(expect.objectContaining({ kind: 'package', id: 't1', method: 'CASH' }));
});

it('Ticket CE exige une référence avant de vendre', () => {
  const onSell = jest.fn();
  renderPanel({ onSell });
  fireEvent.click(screen.getByText(/Abo Or/));
  fireEvent.click(screen.getByRole('button', { name: 'Ticket CE' }));
  fireEvent.click(screen.getByRole('button', { name: /Encaisser/ }));
  expect(onSell).not.toHaveBeenCalled();               // bloqué : réf manquante
  fireEvent.change(screen.getByPlaceholderText(/N° du ticket/), { target: { value: 'ANCV-1' } });
  fireEvent.click(screen.getByRole('button', { name: /Encaisser/ }));
  expect(onSell).toHaveBeenCalledWith(expect.objectContaining({ kind: 'subscription', id: 'pl1', method: 'VOUCHER', voucherRef: 'ANCV-1' }));
});

it('sans acheteur, invite à choisir un membre', () => {
  renderPanel({ buyer: null });
  expect(screen.queryByText(/Carnet 10/)).not.toBeInTheDocument();
});

it('vente réussie : confirmation visible puis acheteur réinitialisé (client suivant)', async () => {
  const onSell = jest.fn().mockResolvedValue(true);
  const onClear = jest.fn();
  renderPanel({ onSell, onClear });
  fireEvent.click(screen.getByText(/Carnet 10/));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Encaisser/ })); });
  expect(screen.getByRole('status')).toHaveTextContent('Carnet 10');
  expect(screen.getByRole('status')).toHaveTextContent('Marie Dupont');
  expect(onClear).toHaveBeenCalled(); // prêt pour le membre suivant
});

it('la confirmation se referme toute seule après quelques secondes', async () => {
  jest.useFakeTimers();
  try {
    const onSell = jest.fn().mockResolvedValue(true);
    renderPanel({ onSell });
    fireEvent.click(screen.getByText(/Carnet 10/));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Encaisser/ })); });
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => { jest.advanceTimersByTime(4000); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

it('vente refusée : pas de confirmation, acheteur conservé pour réessayer', async () => {
  const onSell = jest.fn().mockResolvedValue(false);
  const onClear = jest.fn();
  renderPanel({ onSell, onClear });
  fireEvent.click(screen.getByText(/Carnet 10/));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Encaisser/ })); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(onClear).not.toHaveBeenCalled();
});

it('offre présélectionnée (depuis une pré-inscription) : Encaisser la vend directement', () => {
  const onSell = jest.fn();
  renderPanel({ onSell, initialKey: 'subscription:pl1' });
  fireEvent.click(screen.getByRole('button', { name: /Encaisser/ }));
  expect(onSell).toHaveBeenCalledWith(expect.objectContaining({ kind: 'subscription', id: 'pl1' }));
});

it('utilise les moyens du club et conserve le nom d’un moyen personnalisé', async () => {
  const onSell = jest.fn().mockResolvedValue(true);
  renderPanel({ enhanced: true, quickMethods: ['CARD'], customMethods: ['Carte cadeau'], onSell });
  expect(screen.queryByRole('button', { name: 'Espèces' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Carnet 10'));
  fireEvent.click(screen.getByRole('button', { name: 'Carte cadeau' }));
  fireEvent.click(screen.getByRole('button', { name: /Encaisser 90/ }));
  await waitFor(() => expect(onSell).toHaveBeenCalledWith(expect.objectContaining({ method: 'OTHER', note: 'Carte cadeau' })));
});

it('recherche les offres sans imposer de choisir déjà un acheteur', () => {
  renderPanel({ enhanced: true, buyer: null });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Carnet' } });
  expect(screen.getByText('Carnet 10')).toBeInTheDocument();
  expect(screen.queryByText('Abo Or')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Encaisser' })).toBeDisabled();
});
