import { render, screen, fireEvent } from '@testing-library/react';
import { JoinMatchSheet, JoinMatchSheetMatch } from '../../../components/match/JoinMatchSheet';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { MemberPackage } from '../../../lib/api';

const match: JoinMatchSheetMatch = {
  resourceName: 'Court 1',
  startTime: '2026-09-01T18:00:00.000Z',
  endTime: '2026-09-01T19:30:00.000Z',
  maxPlayers: 4,
  spotsLeft: 2,
  pricePerPlayer: '10.00',
};

const base = {
  match,
  clubName: 'Padel Arena',
  payable: true,
  clubOffered: true,
  onCancel: jest.fn(),
  onJoinAtClub: jest.fn(),
  onPayOnline: jest.fn(),
};

function renderSheet(props: Partial<React.ComponentProps<typeof JoinMatchSheet>> = {}) {
  return render(
    <ThemeProvider>
      <JoinMatchSheet {...base} {...props} />
    </ThemeProvider>,
  );
}

const walletOf = (id: string, amountRemaining: string): MemberPackage => ({
  id, kind: 'WALLET', creditsTotal: null, creditsRemaining: null,
  amountTotal: amountRemaining, amountRemaining, purchasedAt: '2026-06-01T00:00:00Z',
  expiresAt: null, template: { name: 'Porte-monnaie', sportKeys: [] },
});

describe('JoinMatchSheet — 3ᵉ avenue prépayée et « déjà réglé » (2026-08-12)', () => {
  it('propose de régler avec son avoir quand le joueur en a un', () => {
    renderSheet({ packages: [walletOf('p1', '50.00')] });
    expect(screen.getByRole('button', { name: /Porte-monnaie/ })).toBeInTheDocument();
  });

  it('un solde insuffisant reste visible, grisé (jamais masqué)', () => {
    // Part due 10 € (pas d'amountDueCents dans ce test → repli sur pricePerPlayer) ; solde 5 €.
    renderSheet({ packages: [walletOf('p1', '5.00')] });
    const btn = screen.getByRole('button', { name: /Porte-monnaie/ });
    expect(btn).toBeDisabled();
    expect(screen.getByText(/solde insuffisant/i)).toBeInTheDocument();
  });

  it("n'affiche aucune avenue de paiement quand le terrain est déjà réglé", () => {
    renderSheet({ match: { ...match, amountDueCents: 0 }, packages: [walletOf('p1', '50.00')] });
    expect(screen.getByText(/déjà réglé/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Payer en ligne/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Porte-monnaie/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Rejoindre/ })).toBeInTheDocument();
  });

  it('le CTA porte le montant réellement dû, pas le prix affiché de la place', () => {
    renderSheet({ match: { ...match, pricePerPlayer: '10.00', amountDueCents: 400 } });
    // Le hero, lui, garde le prix affiché de la place (10 €) — cf. test suivant.
    expect(screen.getByRole('button', { name: /4€/ })).toBeInTheDocument();
  });

  it('le hero garde le prix AFFICHÉ de la place même si le dû réel diffère', () => {
    renderSheet({ match: { ...match, pricePerPlayer: '10.00', amountDueCents: 400 } });
    expect(screen.getByText('10€')).toBeInTheDocument();
  });

  it('sans amountDueCents (payload antérieur) : repli sur la part, comportement d’avant', () => {
    renderSheet({ match: { ...match, pricePerPlayer: '10.00' } });
    expect(screen.getByRole('button', { name: /10€/ })).toBeInTheDocument();
  });

  it('rien à devoir : le clic rejoint au club, jamais l étape carte (même si payable=true)', () => {
    // ⚠️ Régression trouvée en revue : `online` vaut `payable` par défaut (souvent true), et le
    // clic suivait `online` au lieu de `rienADevoir` — un joueur pouvait se voir présenter un
    // formulaire de carte pour une part nominale sur un terrain déjà soldé.
    const onPayOnline = jest.fn();
    const onJoinAtClub = jest.fn();
    renderSheet({ match: { ...match, amountDueCents: 0 }, payable: true, onPayOnline, onJoinAtClub });
    fireEvent.click(screen.getByRole('button', { name: /Rejoindre/ }));
    expect(onJoinAtClub).toHaveBeenCalled();
    expect(onPayOnline).not.toHaveBeenCalled();
  });
});

// Rattrapage du côté de jeu : le champ est obligatoire à l'inscription depuis le 2026-08-15,
// mais tous les comptes ANTÉRIEURS (et les fiches créées par le club) n'en ont pas.
describe('JoinMatchSheet — couverture par abonnement (2026-08-17)', () => {
  it('dit que c est L ABONNEMENT qui couvre, jamais « l organisateur a déjà réglé »', () => {
    // ⚠️ Les deux raisons de ne rien devoir ne se disent pas pareil : annoncer « le terrain est
    // déjà réglé par l'organisateur » à un abonné est faux, et lui laisse croire qu'il devra
    // payer la prochaine fois.
    renderSheet({ match: { ...match, amountDueCents: 0, subscriptionCoversCents: 1000 } });
    expect(screen.getByText(/votre abonnement/i)).toBeInTheDocument();
    expect(screen.queryByText(/déjà réglé par l’organisateur/)).not.toBeInTheDocument();
  });

  it('sans abonnement, « rien à régler » reste au crédit de l organisateur', () => {
    renderSheet({ match: { ...match, amountDueCents: 0 } });
    expect(screen.getByText(/déjà réglé par l’organisateur/)).toBeInTheDocument();
  });

  it('abonnement à remise : le solde reste à payer, et la remise est NOMMÉE', () => {
    // Sans cette ligne, le joueur voit un CTA à 4 € sous un hero à 10 € sans savoir pourquoi.
    renderSheet({ match: { ...match, pricePerPlayer: '10.00', amountDueCents: 400, subscriptionCoversCents: 600 } });
    expect(screen.getByRole('button', { name: /Payer ma part · 4€/ })).toBeInTheDocument();
    expect(screen.getByText(/Votre abonnement couvre/)).toBeInTheDocument();
  });
});

describe('JoinMatchSheet — rattrapage du côté de jeu (2026-08-15)', () => {
  it("demande le côté quand il n'a jamais été renseigné, et retient le CTA", async () => {
    const onJoinAtClub = jest.fn();
    const onSaveSide = jest.fn().mockResolvedValue(undefined);
    renderSheet({ viewerPlayingSide: null, onSaveSide, onJoinAtClub, payable: false });

    fireEvent.click(screen.getByRole('button', { name: /Rejoindre la partie/ }));
    expect(onJoinAtClub).not.toHaveBeenCalled();
    expect(screen.getByText(/De quel côté jouez-vous/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Peu importe' }));
    fireEvent.click(screen.getByRole('button', { name: /Rejoindre la partie/ }));

    await screen.findByRole('button', { name: /Rejoindre la partie/ });
    expect(onSaveSide).toHaveBeenCalledWith('BOTH');
    expect(onJoinAtClub).toHaveBeenCalled();
  });

  it("un enregistrement en échec ne coûte pas la place", async () => {
    const onJoinAtClub = jest.fn();
    const onSaveSide = jest.fn().mockRejectedValue(new Error('boom'));
    renderSheet({ viewerPlayingSide: null, onSaveSide, onJoinAtClub, payable: false });

    fireEvent.click(screen.getByRole('button', { name: 'Gauche' }));
    fireEvent.click(screen.getByRole('button', { name: /Rejoindre la partie/ }));

    await screen.findByRole('button', { name: /Rejoindre la partie/ });
    expect(onJoinAtClub).toHaveBeenCalled();
  });

  it('ne demande rien à un joueur qui a déjà déclaré son côté', () => {
    renderSheet({ viewerPlayingSide: 'LEFT', onSaveSide: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
  });

  it("ne demande rien quand l'appelant ne fournit pas le geste (hors padel, ou côté pas encore chargé)", () => {
    renderSheet({ viewerPlayingSide: null });
    expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
  });
});
