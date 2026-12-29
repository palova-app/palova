import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DayClosePanel } from '../../../../components/admin/ventes/DayClosePanel';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { AdminRoleContext } from '../../../../lib/admin/adminRole';

jest.mock('../../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1' } }) }));
jest.mock('../../../../lib/api', () => ({
  api: {
    adminCashSession: jest.fn(),
    adminOpenCashSession: jest.fn(),
    adminCloseCashSession: jest.fn(),
    adminReopenCashSession: jest.fn(),
  },
}));
import { api } from '../../../../lib/api';
import type { CashSessionDay } from '../../../../lib/api';

// ⚠️ Annotée explicitement : sans elle, TypeScript infère `null` LITTÉRAL sur `countedCents`
// et `varianceCents`, et toute fixture qui les renseigne devient invalide. Jest ne type-checke
// pas, donc l'erreur ne se voit qu'au `tsc`.
const JOUR: CashSessionDay = {
  businessDate: '2026-09-13', open: false, closed: false,
  openingFloatCents: 0, cashInCents: 0, cashOutCents: 0,
  expectedCents: 0, countedCents: null, varianceCents: null,
  note: null, closedAt: null, openedByUserId: null, closedByUserId: null,
};

const mount = (role: 'ADMIN' | 'STAFF' = 'STAFF') =>
  render(
    <AdminRoleContext.Provider value={role}>
      <ThemeProvider><DayClosePanel date="2026-09-13" /></ThemeProvider>
    </AdminRoleContext.Provider>,
  );

const jour = (o: Partial<CashSessionDay>) =>
  (api.adminCashSession as jest.Mock).mockResolvedValue({ ...JOUR, ...o });

beforeEach(() => {
  jest.clearAllMocks();
  jour({});
});

describe('ce que le tiroir devrait contenir', () => {
  it('décompose l’attendu, pour qu’on puisse refaire l’addition', async () => {
    jour({ open: true, openingFloatCents: 5000, cashInCents: 3000, cashOutCents: 1000, expectedCents: 7000 });
    mount();
    await screen.findByText('Attendu en espèces');
    expect(screen.getByText('50 €')).toBeInTheDocument();
    expect(screen.getByText('30 €')).toBeInTheDocument();
    expect(screen.getByText('-10 €')).toBeInTheDocument();
    expect(screen.getByText('70 €')).toBeInTheDocument();
  });

  // ⚠️ Écrit à l'écran, pas seulement dans le code : sans cette phrase, le caissier cherche
  // pourquoi le total de la journée ne correspond pas à ce qu'il compte dans le tiroir.
  it('dit que seules les espèces se comptent', async () => {
    jour({ open: true });
    mount();
    expect(await screen.findByText(/Espèces uniquement/)).toBeInTheDocument();
    expect(screen.getByText(/relevé de banque/)).toBeInTheDocument();
  });
});

describe('ouvrir la journée', () => {
  // ⚠️ FAIL-OPEN : une journée non ouverte ne bloque aucun encaissement. La carte PROPOSE
  // d'ouvrir, elle ne réclame rien.
  it('propose d’ouvrir sans rien exiger', async () => {
    mount();
    expect(await screen.findByText('Ouvrir la journée')).toBeInTheDocument();
    expect(screen.queryByText('Clôturer la journée')).toBeNull();
  });

  it('envoie le fond de caisse en centimes', async () => {
    (api.adminOpenCashSession as jest.Mock).mockResolvedValue({ ...JOUR, open: true, openingFloatCents: 5000 });
    mount();
    await userEvent.type(await screen.findByLabelText('Fond de caisse'), '50,00');
    await userEvent.click(screen.getByText('Ouvrir la journée'));
    await waitFor(() => expect(api.adminOpenCashSession).toHaveBeenCalledWith('c1', '2026-09-13', 5000, 'tok', undefined));
  });
});

describe('clôturer la journée', () => {
  beforeEach(() => { jour({ open: true, openingFloatCents: 5000, cashInCents: 3000, expectedCents: 8000 }); });

  // ⚠️ L'écart affiché suit ce qu'on TAPE : sinon, pendant la saisie, la couleur et le montant
  // se contredisent.
  it('montre l’écart pendant la saisie, avant toute validation', async () => {
    mount();
    await userEvent.type(await screen.findByLabelText('Espèces comptées'), '78,00');
    expect(screen.getByText('Écart')).toBeInTheDocument();
    expect(screen.getByText('-2 €')).toBeInTheDocument();
  });

  // ⚠️ Un comptoir a des écarts. Refuser la signature ferait inventer un chiffre au caissier.
  it('n’empêche jamais de clôturer sur un écart, et le dit', async () => {
    (api.adminCloseCashSession as jest.Mock).mockResolvedValue({ ...JOUR, closed: true });
    mount();
    await userEvent.type(await screen.findByLabelText('Espèces comptées'), '10,00');
    expect(screen.getByText('Clôturer la journée')).not.toBeDisabled();
    expect(screen.getByText(/n’empêche pas de clôturer/)).toBeInTheDocument();
  });

  it('ne clôture pas sans comptage — il n’y a rien à signer', async () => {
    mount();
    await screen.findByLabelText('Espèces comptées');
    expect(screen.getByText('Clôturer la journée')).toBeDisabled();
  });

  it('transmet le comptage et la note', async () => {
    (api.adminCloseCashSession as jest.Mock).mockResolvedValue({ ...JOUR, closed: true });
    mount();
    await userEvent.type(await screen.findByLabelText('Espèces comptées'), '78,00');
    await userEvent.type(screen.getByLabelText('Note de clôture'), 'Un billet manquant');
    await userEvent.click(screen.getByText('Clôturer la journée'));
    await waitFor(() => expect(api.adminCloseCashSession)
      .toHaveBeenCalledWith('c1', '2026-09-13', 7800, 'Un billet manquant', 'tok', undefined));
  });
});

describe('journée close', () => {
  const close = { closed: true, openingFloatCents: 5000, expectedCents: 8000, countedCents: 7800, varianceCents: -200, note: 'Un billet manquant' };

  it('montre l’écart signé et sa note, sans champ de saisie', async () => {
    jour(close);
    mount();
    await screen.findByText('Caisse close');
    expect(screen.getByText('-2 €')).toBeInTheDocument();
    expect(screen.getByText('Un billet manquant')).toBeInTheDocument();
    expect(screen.queryByLabelText('Espèces comptées')).toBeNull();
  });

  // ⚠️ Rouvrir efface une signature : geste d'ADMIN. Le serveur le tient aussi — l'écran ne
  // fait que ne pas proposer un bouton qui répondrait 403.
  it('ne propose de rouvrir qu’à un administrateur', async () => {
    jour(close);
    mount('STAFF');
    await screen.findByText('Caisse close');
    expect(screen.queryByText('Rouvrir la journée')).toBeNull();
  });

  it('un administrateur peut rouvrir', async () => {
    jour(close);
    (api.adminReopenCashSession as jest.Mock).mockResolvedValue({ ...JOUR, open: true });
    mount('ADMIN');
    await userEvent.click(await screen.findByText('Rouvrir la journée'));
    await waitFor(() => expect(api.adminReopenCashSession).toHaveBeenCalledWith('c1', '2026-09-13', 'tok', '', undefined));
  });
});

it('affiche une panne initiale et permet de réessayer', async () => {
  (api.adminCashSession as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('Connexion perdue');
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(await screen.findByRole('button', { name: 'Ouvrir la journée' })).toBeEnabled();
});

it('ignore une réponse de la journée précédente', async () => {
  let finish!: (v: CashSessionDay) => void;
  (api.adminCashSession as jest.Mock).mockImplementationOnce(() => new Promise(r => { finish = r; }))
    .mockResolvedValueOnce({ ...JOUR, businessDate: '2026-09-14', openingFloatCents: 1700 });
  const wrap = (date: string) => <ThemeProvider><DayClosePanel date={date} /></ThemeProvider>;
  const view = render(wrap('2026-09-13'));
  view.rerender(wrap('2026-09-14'));
  expect(await screen.findByText('17 €')).toBeInTheDocument();
  await act(async () => finish({ ...JOUR, openingFloatCents: 9900 }));
  expect(screen.queryByText('99 €')).not.toBeInTheDocument();
  expect(screen.getByText('17 €')).toBeInTheDocument();
});

it('bloque les doubles clôtures et transmet la version affichée', async () => {
  jour({ open: true, version: 7 });
  let finish!: (v: CashSessionDay) => void;
  (api.adminCloseCashSession as jest.Mock).mockImplementationOnce(() => new Promise(r => { finish = r; }));
  mount();
  fireEvent.change(await screen.findByLabelText('Espèces comptées'), { target: { value: '0' } });
  const button = screen.getByRole('button', { name: 'Clôturer la journée' });
  fireEvent.click(button); fireEvent.click(button);
  expect(api.adminCloseCashSession).toHaveBeenCalledTimes(1);
  expect(api.adminCloseCashSession).toHaveBeenCalledWith('c1', '2026-09-13', 0, null, 'tok', 7);
  await act(async () => finish({ ...JOUR, closed: true, version: 8 }));
});

it('ne transforme pas un comptage illisible en zéro', async () => {
  jour({ open: true });
  mount();
  fireEvent.change(await screen.findByLabelText('Espèces comptées'), { target: { value: 'abc' } });
  expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeDisabled();
});
