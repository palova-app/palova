import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';
import { OpenMatchRailCard, RailMatch } from '@/components/match/OpenMatchRailCard';
import { useRailJoin, RailJoinClub } from '@/components/match/useRailJoin';
import { RailJoinModals } from '@/components/match/RailJoinModals';

// Les jest.fn() vivent DANS la factory (jest.mock() est hoisté au-dessus des imports : toute
// variable externe qu'elle lirait directement — pas juste fermée dessus dans une closure —
// lèverait « Cannot access before initialization »). Ainsi `api.joinOpenMatch` EST le mock,
// directement assertable via `expect(api.joinOpenMatch).toHaveBeenCalled()`.
jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p, // Avatar
  api: {
    joinOpenMatch: jest.fn(), getOpenMatch: jest.fn(),
    createStripeIntent: jest.fn(), confirmParticipantPayment: jest.fn(),
    // Soldes prépayés du viewer sur le club ouvert — 3ᵉ avenue de règlement (JoinMatchSheet).
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    // RailJoinModals lit le côté de jeu déclaré du viewer (rattrapage avant de rejoindre).
    getMyProfile: jest.fn().mockResolvedValue({ playingSide: 'LEFT' }),
    updateMyProfile: jest.fn().mockResolvedValue({}),
  },
}));

const clubVal: { club: { levelSystemEnabled?: boolean } | null } = { club: { levelSystemEnabled: true } };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

// Stub porteur : ce fichier teste QUI propose quoi (les deux boutons, le bouton unique, le
// repli sous le plancher), pas le formulaire Stripe lui-même (couvert par
// StripePaymentStep.test.tsx) — même motif que EventDetail.test.tsx/TournamentDetail.test.tsx.
jest.mock('@/components/booking/StripePaymentStep', () => ({
  __esModule: true,
  default: ({ type, amountLabel }: { type: string; amountLabel: string }) => (
    <div data-testid="stripe-step" data-type={type} data-amount={amountLabel} />
  ),
}));

const CLUB = { name: 'Padel Arena Paris', city: 'Paris', accentColor: '#5e93da' };

function makeMatch(over: Partial<RailMatch> = {}): RailMatch {
  return {
    id: 'm1',
    resourceName: 'Court 1',
    startTime: '2026-07-08T16:00:00.000Z',
    endTime: '2026-07-08T17:30:00.000Z',
    maxPlayers: 4,
    spotsLeft: 2,
    full: false,
    targetLevelMin: 4,
    targetLevelMax: 6,
    players: [
      { userId: 'org', firstName: 'Léa', lastName: 'Martin', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
      { userId: 'p2', firstName: 'Tom', lastName: 'Durand', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
    ],
    ...over,
  };
}

const wrap = (m: RailMatch, opts: {
  club?: typeof CLUB | null; distanceKm?: number | null;
  onJoinFree?: (team: 1 | 2, slot: number) => void; viewerIsParticipant?: boolean; busy?: boolean;
  showSport?: boolean;
} = {}) =>
  render(<ThemeProvider>
    <OpenMatchRailCard match={m} club={opts.club} distanceKm={opts.distanceKm} href="/parties/m1" timezone="Europe/Paris"
      onJoinFree={opts.onJoinFree} viewerIsParticipant={opts.viewerIsParticipant} busy={opts.busy}
      showSport={opts.showSport} />
  </ThemeProvider>);

describe('OpenMatchRailCard', () => {
  // Le rétablissement appartient au cycle, pas au corps de chaque test (cf. CLAUDE.md, piège
  // des faux timers qui fuient) : toute mutation de clubVal.club est ainsi bornée à son test.
  afterEach(() => { clubVal.club = { levelSystemEnabled: true }; });

  it('avec club : nom du club, distance, sièges vides, lien', () => {
    wrap(makeMatch(), { club: CLUB, distanceKm: 3.4 });
    expect(screen.getByText('Padel Arena Paris')).toBeInTheDocument();
    expect(screen.getByText('· 3 km')).toBeInTheDocument();
    expect(screen.getAllByTestId('empty-seat')).toHaveLength(2);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/parties/m1');
  });

  it('sans club : ni nom de club, ni liseré identitaire', () => {
    const { container } = wrap(makeMatch());
    expect(screen.queryByText('Padel Arena Paris')).not.toBeInTheDocument();
    expect(container.querySelector('[data-club-band]')).toBeNull();
  });

  it('chips type + genre : Classée par défaut, Amicale si competitive=false, Féminine', () => {
    const { unmount } = wrap(makeMatch({ gender: 'WOMEN' }));
    expect(screen.getByText('Classée')).toBeInTheDocument();
    expect(screen.getByText('Féminine')).toBeInTheDocument();
    unmount();
    wrap(makeMatch({ competitive: false }));
    expect(screen.getByText('Amicale')).toBeInTheDocument();
  });

  // ⚠️ `showSport` est décidé par l'APPELANT : la carte ne voit qu'une partie et ne peut pas
  // trancher seule si l'ensemble affiché couvre plusieurs sports.
  it('pastille sport quand showSport est vrai', () => {
    wrap(makeMatch({ sport: { key: 'tennis', name: 'Tennis' } }), { showSport: true });
    expect(screen.getByText('Tennis')).toBeInTheDocument();
  });

  it('pas de pastille sport sans showSport, ni sans sport', () => {
    const { unmount } = wrap(makeMatch({ sport: { key: 'tennis', name: 'Tennis' } }), { showSport: false });
    expect(screen.queryByText('Tennis')).toBeNull();
    unmount();
    wrap(makeMatch(), { showSport: true });
    expect(screen.queryByText('Tennis')).toBeNull();
  });

  it('complet : chip Complet, lien « Voir la partie », aucun siège vide', () => {
    wrap(makeMatch({
      full: true, spotsLeft: 0,
      players: [
        { userId: 'u1', firstName: 'A', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1, slot: 0 },
        { userId: 'u2', firstName: 'B', lastName: 'B', avatarUrl: null, isOrganizer: false, team: 1, slot: 1 },
        { userId: 'u3', firstName: 'C', lastName: 'C', avatarUrl: null, isOrganizer: false, team: 2, slot: 0 },
        { userId: 'u4', firstName: 'D', lastName: 'D', avatarUrl: null, isOrganizer: false, team: 2, slot: 1 },
      ],
    }));
    expect(screen.getByText('Complet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voir la partie/ })).toBeInTheDocument();
    expect(screen.queryAllByTestId('empty-seat')).toHaveLength(0);
  });

  it('non complet : lien « Rejoindre la partie » et méta Tous niveaux sans fourchette', () => {
    wrap(makeMatch({ targetLevelMin: null, targetLevelMax: null }));
    expect(screen.getByRole('link', { name: /Rejoindre la partie/ })).toBeInTheDocument();
    expect(screen.getByText(/Tous niveaux/)).toBeInTheDocument();
  });

  it('système de niveau désactivé : aucune chip de niveau (ni fourchette, ni « Tous niveaux »)', () => {
    clubVal.club = { levelSystemEnabled: false };
    wrap(makeMatch());
    expect(screen.queryByText('Niveau 4 à 6')).not.toBeInTheDocument();
    expect(screen.queryByText(/Tous niveaux/)).not.toBeInTheDocument();
  });

  it('système de niveau désactivé : aucune chip Classée/Amicale (le classement n\'existe pas)', () => {
    clubVal.club = { levelSystemEnabled: false };
    const { unmount } = wrap(makeMatch());
    expect(screen.queryByText('Classée')).not.toBeInTheDocument();
    unmount();
    wrap(makeMatch({ competitive: false }));
    expect(screen.queryByText('Amicale')).not.toBeInTheDocument();
  });

  it('système de niveau désactivé : le genre reste affiché (axe indépendant du niveau)', () => {
    clubVal.club = { levelSystemEnabled: false };
    wrap(makeMatch({ gender: 'WOMEN' }));
    expect(screen.getByText('Féminine')).toBeInTheDocument();
  });

  it('mini-terrain : rend les 4 places (2 joueurs, 2 sièges vides), lecture seule sans onJoinFree', () => {
    wrap(makeMatch());
    expect(screen.getByText('Léa Martin')).toBeInTheDocument();
    expect(screen.getByText('Tom Durand')).toBeInTheDocument();
    expect(screen.getAllByTestId('empty-seat')).toHaveLength(2);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('mini-terrain : rangée « Équipe 1 / Équipe 2 » visible malgré la taille compacte', () => {
    wrap(makeMatch());
    expect(screen.getByText('Équipe 1')).toBeInTheDocument();
    expect(screen.getByText('Équipe 2')).toBeInTheDocument();
  });

  it('niveau et type de partie sur la même ligne (chips)', () => {
    wrap(makeMatch());
    expect(screen.getByText('Niveau 4 à 6')).toBeInTheDocument();
    expect(screen.getByText('Classée')).toBeInTheDocument();
  });

  it('onJoinFree fourni : les places libres deviennent des boutons tapables', () => {
    const onJoinFree = jest.fn();
    wrap(makeMatch(), { onJoinFree });
    const btn = screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0];
    fireEvent.click(btn);
    expect(onJoinFree).toHaveBeenCalled();
  });

  it('viewerIsParticipant : fanion « Vous jouez », aucune place tapable même avec onJoinFree', () => {
    wrap(makeMatch(), { onJoinFree: jest.fn(), viewerIsParticipant: true });
    expect(screen.getByText('Vous jouez')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('viewerIsParticipant (non complet) : le lien de la carte dit « Voir », pas « Rejoindre »', () => {
    wrap(makeMatch(), { viewerIsParticipant: true });
    expect(screen.getByRole('link', { name: /Voir la partie/ })).toBeInTheDocument();
  });

  it('complet + viewerIsParticipant : le fanion « Vous jouez » cohabite avec la chip « Complet »', () => {
    wrap(makeMatch({ full: true, spotsLeft: 0 }), { viewerIsParticipant: true });
    expect(screen.getByText('Vous jouez')).toBeInTheDocument();
    expect(screen.getByText('Complet')).toBeInTheDocument();
  });

  it('busy : les places libres sont désactivées', () => {
    wrap(makeMatch(), { onJoinFree: jest.fn(), busy: true });
    const btn = screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0];
    expect(btn).toBeDisabled();
  });

  it('le lien couvre toute la carte et reste seul <a> — un tap hors des places navigue', () => {
    wrap(makeMatch(), { onJoinFree: jest.fn() });
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

const RAIL_CLUB: RailJoinClub = { slug: 'padel-arena-paris', name: 'Padel Arena Paris' };

// Harnais minimal reproduisant le montage réel d'un rail (OpenMatchesShowcase / DiscoverMatches) :
// useRailJoin + OpenMatchRailCard + RailJoinModals câblés ensemble — la confirmation systématique
// (Task 8) ne vit dans AUCUN des deux composants pris isolément, seulement dans leur assemblage.
function RailWithJoin({ match, token, viewerLevel, myClubSlugs, club }: {
  match: RailMatch;
  token: string | null;
  viewerLevel: number | null;
  myClubSlugs: Set<string>;
  club: RailJoinClub;
}) {
  const j = useRailJoin({ token, viewerLevel, myClubSlugs });
  return (
    <ThemeProvider>
      <OpenMatchRailCard match={j.applyPatch(match)} href="/parties/m1" timezone="Europe/Paris"
        busy={j.busyId === match.id}
        onJoinFree={(team, slot) => j.requestJoin(match, club, { team, slot })} />
      <RailJoinModals j={j} />
    </ThemeProvider>
  );
}

// Viewer connecté, déjà membre du club de la carte, niveau (5) dans la fourchette par défaut de
// `makeMatch` (4 à 6) — aucun avertissement (ni niveau, ni nouveau club) à donner : seule la
// confirmation systématique doit encore déclencher le dialogue.
//
// `stripeActive`/`requireOnlinePayment` sont des propriétés DU CLUB DE LA CARTE (`RailJoinClub`),
// pas une config globale du hook : un rail multi-clubs (DiscoverMatches) affiche des cartes de
// clubs différents, chacun avec sa propre capacité Stripe — cf. useRailJoin.ts.
function monterRailAvecViewerMembre(over: Partial<RailMatch> & { stripeActive?: boolean; requireOnlinePayment?: boolean } = {}) {
  const { stripeActive, requireOnlinePayment, ...matchOver } = over;
  const match = makeMatch(matchOver);
  const club: RailJoinClub = { ...RAIL_CLUB, stripeActive, requireOnlinePayment };
  const ecran = render(
    <RailWithJoin match={match} token="tok" viewerLevel={5} myClubSlugs={new Set([RAIL_CLUB.slug])} club={club} />,
  );
  // `fireEvent`, pas `userEvent` : la place tapable vit dans un sous-arbre `pointer-events:
  // auto` posé À L'INTÉRIEUR d'un conteneur `pointer-events: none` (cf. commentaire
  // OpenMatchRailCard) — jsdom ne recalcule pas assez finement la cascade CSS pour que le
  // contrôle de visibilité de `userEvent` (qui s'appuie sur `pointer-events` calculé) laisse
  // passer le clic ; les tests existants du fichier cliquent déjà ces places via `fireEvent`.
  const rejoindreUnePlaceLibre = async () => {
    fireEvent.click(ecran.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0]);
  };
  return { ecran, rejoindreUnePlaceLibre };
}

describe('confirmation systématique dans les rails', () => {
  beforeEach(() => {
    (api.joinOpenMatch as jest.Mock).mockReset().mockResolvedValue({ id: 'm1' });
    (api.getOpenMatch as jest.Mock).mockReset().mockResolvedValue(makeMatch());
  });

  it('demande confirmation même pour un membre du club dans sa fourchette de niveau', async () => {
    // Cas nominal : aucun avertissement à donner — c'est le montant qui justifie la confirmation.
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({ pricePerPlayer: '6.25' });
    await rejoindreUnePlaceLibre();

    // `JoinMatchSheet` est NOMMÉE (contrairement à l'ancien `ConfirmDialog`, anonyme) : on la
    // cible par son nom accessible, puis on vérifie titre + montant à l'intérieur.
    const dialog = await ecran.findByRole('dialog', { name: 'Rejoindre cette partie' });
    expect(within(dialog).getByText('Rejoindre cette partie')).toBeInTheDocument();
    expect(within(dialog).getByText(/6,25/)).toBeInTheDocument();
    expect(api.joinOpenMatch).not.toHaveBeenCalled();
  });

  it('ne rejoint qu’après confirmation', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({ pricePerPlayer: '6.25' });
    await rejoindreUnePlaceLibre();
    await userEvent.click(ecran.getByRole('button', { name: 'Rejoindre la partie' }));

    expect(api.joinOpenMatch).toHaveBeenCalledTimes(1);
  });
});

describe('payer sa part depuis la confirmation (rails)', () => {
  beforeEach(() => {
    (api.joinOpenMatch as jest.Mock).mockReset().mockResolvedValue({ id: 'm1' });
    (api.getOpenMatch as jest.Mock).mockReset().mockResolvedValue(makeMatch());
    (api.createStripeIntent as jest.Mock).mockReset().mockResolvedValue({
      clientSecret: 'secret', type: 'payment', stripeAccountId: 'acct_1', customerSessionClientSecret: null,
    });
    (api.confirmParticipantPayment as jest.Mock).mockReset().mockResolvedValue({ ok: true });
  });

  // La feuille de participation présente les deux avenues comme la modale de réservation : deux
  // cartes à choisir, puis UN bouton d'action dont le libellé suit le choix.
  it('propose les deux voies quand le club accepte la CB sans l’exiger', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '6.25', stripeActive: true, requireOnlinePayment: false,
    });
    await rejoindreUnePlaceLibre();

    expect(ecran.getByRole('button', { name: /Payer en ligne/ })).toBeInTheDocument();
    expect(ecran.getByRole('button', { name: /Régler au club/ })).toBeInTheDocument();
    // Le paiement en ligne est l'avenue par défaut → c'est lui que porte le bouton d'action.
    expect(ecran.getByRole('button', { name: /Payer ma part/ })).toBeInTheDocument();
  });

  it('n’offre que le paiement en ligne quand le club l’exige', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '6.25', stripeActive: true, requireOnlinePayment: true,
    });
    await rejoindreUnePlaceLibre();

    expect(ecran.getByRole('button', { name: /Payer ma part/ })).toBeInTheDocument();
    expect(ecran.queryByRole('button', { name: /Régler au club/ })).not.toBeInTheDocument();
  });

  it('retombe sur le règlement au club quand la part est sous le minimum Stripe', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '0.40', stripeActive: true, requireOnlinePayment: true,
    });
    await rejoindreUnePlaceLibre();

    expect(ecran.getByRole('button', { name: 'Rejoindre la partie' })).toBeInTheDocument();
    expect(ecran.queryByRole('button', { name: /Payer ma part/ })).not.toBeInTheDocument();
  });

  it('« Régler au club » rejoint sans passer par Stripe', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '6.25', stripeActive: true, requireOnlinePayment: false,
    });
    await rejoindreUnePlaceLibre();
    await userEvent.click(ecran.getByRole('button', { name: /Régler au club/ }));
    await userEvent.click(ecran.getByRole('button', { name: 'Rejoindre la partie' }));

    expect(api.joinOpenMatch).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ settle: 'CLUB' }),
    );
  });

  // Un club dont le rail n'a PAS l'info Stripe (rail cross-club DiscoverMatches — la route
  // nationale ne porte pas la capacité Stripe par club, décision documentée du Task 16) se
  // comporte comme avant : « Rejoindre » seul, réglé au club.
  it('sans info Stripe sur la carte (rail cross-club) : « Rejoindre » seul, réglé au club', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({ pricePerPlayer: '6.25' });
    await rejoindreUnePlaceLibre();

    expect(ecran.getByRole('button', { name: 'Rejoindre la partie' })).toBeInTheDocument();
    expect(ecran.queryByRole('button', { name: /Payer ma part/ })).not.toBeInTheDocument();
    // Une seule avenue possible → elle est annoncée, mais rien n'est à choisir.
    expect(ecran.queryByRole('button', { name: /Régler au club/ })).not.toBeInTheDocument();
  });

  it('« Payer ma part » rejoint PUIS ouvre l’étape Stripe DANS la même feuille (place déjà tenue)', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '6.25', stripeActive: true, requireOnlinePayment: false,
    });
    await rejoindreUnePlaceLibre();
    const feuille = await ecran.findByRole('dialog', { name: 'Rejoindre cette partie' });
    await userEvent.click(ecran.getByRole('button', { name: /Payer ma part/ }));

    await waitFor(() => expect(api.joinOpenMatch).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ settle: 'ONLINE' }),
    ));
    const step = await ecran.findByTestId('stripe-step');
    expect(step).toHaveAttribute('data-type', 'payment');
    // ⚠️ UNE SEULE PAGE : le formulaire de carte apparaît DANS la feuille déjà ouverte — c'est
    // le même nœud de dialogue qu'avant le clic, pas un second dialogue monté par-dessus.
    expect(feuille).toContainElement(step);
    expect(ecran.getAllByRole('dialog')).toHaveLength(1);
    // ⚠️ Annuler cette étape ne rejoue PAS le join : la place est déjà prise, tenue 15 min par
    // le job de nettoyage — cf. CLAUDE.md. Un aller-retour réseau de moins à observer ici : on
    // vérifie seulement que l'appel de join n'a pas lieu une seconde fois.
    expect(api.joinOpenMatch).toHaveBeenCalledTimes(1);
  });

  // ⚠️ Preuve COMPORTEMENTALE de l'invariant documenté (CLAUDE.md, RailJoinModals) : annuler
  // l'étape Stripe ne « déjoint » jamais le joueur. `StripePaymentStep` est stubbé plus haut
  // dans ce fichier (il ne rend qu'un `<div data-testid="stripe-step">`), donc on ne peut pas
  // fermer via un bouton du formulaire — on passe par le VRAI mécanisme de fermeture de la
  // feuille (Échap, cf. components/match/JoinMatchSheet.tsx), non mocké ici.
  it('annuler l’étape Stripe par le vrai mécanisme de la feuille (Échap) ne rejoint pas deux fois', async () => {
    const { rejoindreUnePlaceLibre, ecran } = monterRailAvecViewerMembre({
      pricePerPlayer: '6.25', stripeActive: true, requireOnlinePayment: false,
    });
    await rejoindreUnePlaceLibre();
    await userEvent.click(ecran.getByRole('button', { name: /Payer ma part/ }));
    await ecran.findByTestId('stripe-step');
    expect(api.joinOpenMatch).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(ecran.queryByTestId('stripe-step')).not.toBeInTheDocument());
    // Un rail ne peut de toute façon pas quitter une partie (pas de leave dans useRailJoin) :
    // la seule preuve possible ici est qu'annuler ne redéclenche PAS un second join.
    expect(api.joinOpenMatch).toHaveBeenCalledTimes(1);
  });
});
