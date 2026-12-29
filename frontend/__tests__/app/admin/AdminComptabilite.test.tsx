import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminComptabilitePage from '../../../app/admin/comptabilite/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext } from '../../../lib/admin/adminRole';

jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1' } }) }));
// ⚠️ La page fait DEUX appels : le récap du mois, et les engagements (qui ne dépendent pas du
// mois). Une suite qui oublie le second voit tout rougir — la page appelle une fonction absente
// du faux module.
jest.mock('../../../lib/api', () => ({
  api: {
    adminAccountingSummary: jest.fn(),
    adminAccountingCommitments: jest.fn(),
    adminAccountingExport: jest.fn(),
  },
}));
import { api } from '../../../lib/api';

const mount = (role: 'ADMIN' | 'STAFF' = 'ADMIN') =>
  render(<AdminRoleContext.Provider value={role}><ThemeProvider><AdminComptabilitePage /></ThemeProvider></AdminRoleContext.Provider>);

const EMPTY = {
  year: 2026, month: 7, totalsByMethod: {}, collected: '0.00', refunded: '0.00',
  byDay: [], byNature: [], byCollector: [], customMethods: [],
  previous: { collected: '0.00' }, lastYear: { collected: '0.00' },
};

/** Un mois nourri : 100 € encaissés, dont 20 € de remboursement déjà déduits. */
const MOIS = {
  ...EMPTY,
  // Montants choisis pour ne se croiser nulle part : un total répété ferait passer une
  // ambiguïté de fixture pour un doublon d'écran.
  totalsByMethod: { CASH: '62.00', CARD: '38.00', PACK_CREDIT: '25.00', SUBSCRIPTION: '16.00' },
  collected: '100.00',
  refunded: '20.00',
  byDay: [{ date: '2026-07-03', net: '40.00' }, { date: '2026-07-10', net: '60.00' }],
  byNature: [
    { nature: 'COURT', amount: '70.00', count: 3 },
    { nature: 'PACKAGE_SALE', amount: '30.00', count: 1 },
  ],
  byCollector: [
    { userId: 'u1', name: 'Nadia Bernard', amount: '80.00', count: 3 },
    { userId: null, name: null, amount: '20.00', count: 1 },
  ],
  customMethods: [{ note: 'Coupon Sport', amount: '12.00', count: 2 }],
};

const ENGAGEMENTS = {
  prepaid: {
    deferredCents: 0, entriesRemaining: 0, walletRemainingCents: 0, holders: 0,
    expiringSoon: { count: 0, deferredCents: 0 },
  },
  recurring: { monthlyCents: 0, activeCount: 0, pastDueCount: 0 },
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.adminAccountingSummary as jest.Mock).mockResolvedValue(EMPTY);
  (api.adminAccountingCommitments as jest.Mock).mockResolvedValue(ENGAGEMENTS);
});

describe('garde de rôle', () => {
  it('viewer STAFF : page réservée aux administrateurs, aucun fetch', async () => {
    mount('STAFF');
    expect(screen.getByText(/réservée aux administrateurs/i)).toBeInTheDocument();
    expect(api.adminAccountingSummary).not.toHaveBeenCalled();
  });

  it('viewer ADMIN : charge le récap mensuel', async () => {
    mount('ADMIN');
    await waitFor(() => expect(api.adminAccountingSummary).toHaveBeenCalled());
  });
});

describe('ce que la page montre', () => {
  beforeEach(() => { (api.adminAccountingSummary as jest.Mock).mockResolvedValue(MOIS); });

  it('écrit l’encaissé net en vedette, et ne le répète pas en tuile', async () => {
    mount();
    await screen.findAllByText('100 €');
    // ⚠️ « une notion, un chiffre ». Le total encaissé n'est écrit qu'au hero ; les tuiles
    // portent les AUTRES notions. Il reparaît au centre du donut, et c'est acceptable : ce
    // centre totalise exactement les parts qu'on lui a données (les seuls moyens d'ARGENT),
    // donc c'est le même calcul — il ne peut pas diverger du hero, seulement le confirmer.
    const tuiles = screen.getAllByText('100 €').filter((n) => n.closest('[data-tile]'));
    expect(tuiles).toHaveLength(0);
  });

  it('ventile d’où vient l’argent, avec le nombre de ventes', async () => {
    mount();
    await screen.findByText('D’où vient l’argent');
    expect(screen.getAllByText('Terrains').length).toBeGreaterThan(0);
    expect(screen.getByText('3 ventes')).toBeInTheDocument();
    expect(screen.getByText('1 vente')).toBeInTheDocument();
  });

  it('nomme qui a encaissé, et appelle « En ligne » ce qui n’a personne au comptoir', async () => {
    mount();
    await screen.findByText('Qui a encaissé');
    expect(screen.getByText('Nadia Bernard')).toBeInTheDocument();
    expect(screen.getByText('En ligne')).toBeInTheDocument();
  });

  // ⚠️ Le défaut d'origine : les moyens que le club a baptisés lui-même s'encaissent sous
  // OTHER et la compta les fondait tous dans une ligne « Autre ».
  it('donne sa ligne à un moyen que le club a nommé lui-même', async () => {
    mount();
    expect(await screen.findByText('Coupon Sport')).toBeInTheDocument();
  });

  // ⚠️ Le cœur métier : un carnet consommé occupe un terrain sans faire entrer un euro.
  // Les mêler faisait annoncer 292 € au-dessus d'une liste qui en totalisait 490.
  it('sépare les consommations prépayées de l’argent, et le dit', async () => {
    mount();
    expect(await screen.findByText(/Consommations prépayées/)).toBeInTheDocument();
    expect(screen.getByText(/ne comptent[\s\S]*pas dans l’encaissé/)).toBeInTheDocument();
    // Le prépayé est totalisé à part (25 + 16 = 41 €), jamais ajouté à l'encaissé (100 €).
    const tuile = screen.getByText('Prépayé consommé').closest('[data-tile]') as HTMLElement;
    expect(within(tuile).getByText('41 €')).toBeInTheDocument();
  });

  // ⚠️ « 100 € » ne se lit pas tout seul : c'est beaucoup ou peu selon le club et la saison.
  it('pose les deux repères, avec leur variation', async () => {
    (api.adminAccountingSummary as jest.Mock).mockResolvedValue({
      ...MOIS, previous: { collected: '80.00' }, lastYear: { collected: '125.00' },
    });
    mount();
    expect(await screen.findByText('Mois précédent')).toBeInTheDocument();
    expect(screen.getByText('Il y a un an')).toBeInTheDocument();
    expect(screen.getByText('▲ +25 %')).toBeInTheDocument();   // 100 contre 80
    expect(screen.getByText('▼ −20 %')).toBeInTheDocument();   // 100 contre 125
  });

  // Diviser par zéro n'a pas de sens, et « +0 % » serait un mensonge : on n'écrit rien.
  it('n’invente aucun pourcentage face à un repère vide', async () => {
    mount();
    expect(await screen.findByText('Mois précédent')).toBeInTheDocument();
    // Ciblé sur les marqueurs de variation : le « % » existe aussi dans la légende des parts.
    expect(screen.queryByText(/[▲▼]/)).toBeNull();
  });

  it('la moyenne par jour se rapporte aux jours qui ont bougé', async () => {
    mount();
    // 100 € sur 2 jours d'activité — pas sur les 31 jours de juillet.
    await screen.findByText('50 €');
    expect(screen.getByText(/2 jours qui ont bougé/)).toBeInTheDocument();
  });
});

describe('ce que le club doit encore', () => {
  const avecEngagements = (o: Partial<typeof ENGAGEMENTS>) =>
    (api.adminAccountingCommitments as jest.Mock).mockResolvedValue({ ...ENGAGEMENTS, ...o });

  it('pose l’argent encaissé d’avance et la prestation due CÔTE À CÔTE, jamais additionnés', async () => {
    avecEngagements({
      prepaid: {
        deferredCents: 9000, entriesRemaining: 12, walletRemainingCents: 10000, holders: 4,
        expiringSoon: { count: 0, deferredCents: 0 },
      },
    });
    mount();
    await screen.findByText('Ce qui est déjà payé, pas encore joué');
    const argent = screen.getByText('Encaissé d’avance').closest('[data-tile]') as HTMLElement;
    expect(within(argent).getByText('90 €')).toBeInTheDocument();
    const entrees = screen.getByText('Entrées restantes').closest('[data-tile]') as HTMLElement;
    expect(within(entrees).getByText('12')).toBeInTheDocument();
    const pm = screen.getByText('Porte-monnaie').closest('[data-tile]') as HTMLElement;
    expect(within(pm).getByText('100 €')).toBeInTheDocument();
    // 90 € et 100 € coexistent : le total serait faux, et il n'est écrit nulle part.
    expect(screen.queryByText('190 €')).toBeNull();
  });

  it('nomme ce qui expire bientôt, et dit quoi en faire', async () => {
    avecEngagements({
      prepaid: {
        deferredCents: 20000, entriesRemaining: 20, walletRemainingCents: 0, holders: 6,
        expiringSoon: { count: 3, deferredCents: 4500 },
      },
    });
    mount();
    expect(await screen.findByText(/3 soldes expirent dans/)).toBeInTheDocument();
    expect(screen.getByText(/c’est le moment de\s+l’appeler/)).toBeInTheDocument();
  });

  it('un club sans prépayé le dit, au lieu d’afficher des zéros', async () => {
    mount();
    expect(await screen.findByText(/tout ce qui a été vendu a été joué/)).toBeInTheDocument();
    expect(screen.queryByText('Encaissé d’avance')).toBeNull();
  });

  it('annonce le revenu récurrent du mois prochain', async () => {
    avecEngagements({ recurring: { monthlyCents: 48000, activeCount: 12, pastDueCount: 0 } });
    mount();
    await screen.findByText('Le mois prochain');
    expect(screen.getByText('480 €')).toBeInTheDocument();
    expect(screen.getByText(/de 12 abonnés/)).toBeInTheDocument();
  });

  // ⚠️ Sans impayé, il n'y a rien à répartir : une barre à une seule part est pleine à 100 %
  // et se lit comme un séparateur, pas comme une mesure.
  it('ne dessine aucune barre quand tout le monde est à jour', async () => {
    avecEngagements({ recurring: { monthlyCents: 48000, activeCount: 12, pastDueCount: 0 } });
    mount();
    await screen.findByText('Le mois prochain');
    expect(screen.queryByText('À jour')).toBeNull();
  });

  it('dessine la barre dès qu’il y a un impayé à montrer', async () => {
    avecEngagements({ recurring: { monthlyCents: 48000, activeCount: 12, pastDueCount: 2 } });
    mount();
    await screen.findByText('Le mois prochain');
    expect(screen.getByText('À jour')).toBeInTheDocument();
    expect(screen.getByText('Impayé')).toBeInTheDocument();
  });

  // ⚠️ Un impayé n'est pas un abonné perdu : ses créneaux restent couverts (la couverture
  // dépend de la DATE, pas du statut). Le dire, sinon le club croit avoir perdu des abonnés.
  it('sort l’impayé du revenu sans le faire passer pour un abonné perdu', async () => {
    avecEngagements({ recurring: { monthlyCents: 48000, activeCount: 12, pastDueCount: 2 } });
    mount();
    await screen.findByText('Le mois prochain');
    expect(screen.getByText(/2 abonnements sont en\s+impayé/)).toBeInTheDocument();
    expect(screen.getByText(/créneaux restent couverts/)).toBeInTheDocument();
  });

  // ⚠️ Ces deux panneaux disent « où en est le club AUJOURD'HUI », pas « ce mois-ci » : ils
  // restent donc affichés sur un mois muet, moment où ils sont le plus utiles.
  it('reste affiché sur un mois où rien ne s’est passé', async () => {
    avecEngagements({ recurring: { monthlyCents: 48000, activeCount: 12, pastDueCount: 0 } });
    mount();
    await screen.findByText(/Rien à compter en/);
    expect(screen.getByText('Le mois prochain')).toBeInTheDocument();
  });

  // Un éclairage, pas la réponse à « où en est mon mois » : son échec ne doit rien alarmer.
  it('son échec ne fait pas rougir la page', async () => {
    (api.adminAccountingCommitments as jest.Mock).mockRejectedValue(new Error('boom'));
    (api.adminAccountingSummary as jest.Mock).mockResolvedValue(MOIS);
    mount();
    await screen.findByText('D’où vient l’argent');
    expect(screen.queryByText('Le mois prochain')).toBeNull();
    expect(screen.queryByText(/boom/)).toBeNull();
  });
});

describe('choix du mois', () => {
  it('propose des flèches, plus aucun menu déroulant natif', async () => {
    const { container } = mount();
    await waitFor(() => expect(api.adminAccountingSummary).toHaveBeenCalled());
    expect(container.querySelector('select')).toBeNull();
    expect(screen.getByLabelText('Mois précédent')).toBeInTheDocument();
    expect(screen.getByLabelText('Mois suivant')).toBeInTheDocument();
  });

  // ⚠️ Un mois qui n'a pas commencé n'a rien à montrer, et une page vide se lit comme une panne.
  it('n’emmène pas dans le futur : la flèche suivante est éteinte sur le mois courant', async () => {
    mount();
    await waitFor(() => expect(api.adminAccountingSummary).toHaveBeenCalled());
    expect(screen.getByLabelText('Mois suivant')).toBeDisabled();
  });

  it('reculer d’un mois recharge la période', async () => {
    mount();
    await waitFor(() => expect(api.adminAccountingSummary).toHaveBeenCalled());
    const now = new Date();
    const attendu = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    await userEvent.click(screen.getByLabelText('Mois précédent'));

    await waitFor(() => {
      const appels = (api.adminAccountingSummary as jest.Mock).mock.calls;
      const dernier = appels[appels.length - 1];
      expect(dernier[1]).toBe(attendu.getFullYear());
      expect(dernier[2]).toBe(attendu.getMonth() + 1);
    });
    // La flèche « suivant » se rallume dès qu'on n'est plus sur le mois courant.
    expect(screen.getByLabelText('Mois suivant')).not.toBeDisabled();
  });
});

describe('mois muet', () => {
  // ⚠️ Un mois où rien ne s'est passé se dit UNE fois. Monter les cinq panneaux empilait
  // quatre phrases quasi identiques sous des titres qui promettaient chacun une analyse :
  // on lit alors une panne, pas un mois calme.
  it('le dit une seule fois, sans empiler des panneaux vides', async () => {
    mount();
    expect(await screen.findByText(/Rien à compter en/)).toBeInTheDocument();
    expect(screen.queryByText('D’où vient l’argent')).toBeNull();
    expect(screen.queryByText('Qui a encaissé')).toBeNull();
    expect(screen.queryByText('Jour par jour')).toBeNull();
    expect(screen.queryByText(/Consommations prépayées/)).toBeNull();
  });

  it('garde les flèches pour aller voir ailleurs', async () => {
    mount();
    await screen.findByText(/Rien à compter en/);
    expect(screen.getByLabelText('Mois précédent')).not.toBeDisabled();
  });

  // Un mois qui n'a vu QUE du prépayé n'est PAS muet : zéro euro est entré, mais des terrains
  // ont été occupés — c'est précisément ce que la page doit savoir distinguer.
  it('un mois sans argent mais avec du prépayé reste analysé', async () => {
    (api.adminAccountingSummary as jest.Mock).mockResolvedValue({
      ...EMPTY, totalsByMethod: { PACK_CREDIT: '25.00' },
    });
    mount();
    expect(await screen.findByText(/Consommations prépayées/)).toBeInTheDocument();
    expect(screen.queryByText(/Rien à compter en/)).toBeNull();
    // Pas de moyenne inventée quand aucun euro n'est entré.
    const tuile = screen.getByText('Par jour d’activité').closest('[data-tile]') as HTMLElement;
    expect(within(tuile).getByText('—')).toBeInTheDocument();
  });
});
