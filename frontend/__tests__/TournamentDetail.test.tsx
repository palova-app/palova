/**
 * Tests — TournamentDetailPage — parcours d'inscription payante (Task 17)
 * Scope : StripePaymentStep rendu après register({ payment }), mode setup, flux libre inchangé.
 */
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TournamentDetailClient } from '../app/tournois/[id]/TournamentDetailClient';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

// --- Mocks composants lourds ------------------------------------------------
// Le hero est stubé : son RENDU (lien tel:/mailto: vs bouton) est couvert par
// TournamentHero.test.tsx. Ici on vérifie ce dont la PAGE répond — qu'elle lui transmet bien
// le canal lu par la route authentifiée, d'où l'exposition de `contact` en attribut.
jest.mock('../components/tournament/TournamentHero', () => ({
  TournamentHero: ({ onContactReferee, contact }: {
    onContactReferee?: () => void;
    contact?: { messaging: boolean; phone: string | null; email: string | null } | null;
  }) => (
    <div data-testid="tournament-hero"
      data-contact={contact ? `${contact.messaging ? 'dm' : ''}|${contact.phone ?? ''}|${contact.email ?? ''}` : ''}>
      {onContactReferee && <button onClick={onContactReferee}>Contacter</button>}
    </div>
  ),
  MetaCards: () => null,
}));
// Stub porteur : la PAGE est responsable de CE qu'elle transmet au partage (texte enrichi,
// URL versionnée), désormais transmis au bloc de partage.
jest.mock('../components/tournament/player/SharePanel', () => ({
  SharePanel: ({ url: shareUrl, shareText }: { url: string; shareText?: string }) => (
    <div data-testid="share-actions" data-url={shareUrl ?? ''} data-text={shareText ?? ''} />
  ),
}));
jest.mock('../components/tournament/MyRegistrationCard', () => ({
  MyRegistrationCard: () => null,
}));
jest.mock('../components/tournament/ProfileCompletion', () => ({
  ProfileCompletion: () => null,
}));
jest.mock('../components/tournament/PartnerField', () => ({
  PartnerField: ({ onSelect }: { onSelect: (p: { id: string; firstName: string; lastName: string }) => void }) => (
    <button
      data-testid="select-partner"
      onClick={() => onSelect({ id: 'u2', firstName: 'Partner', lastName: 'User' })}
    >
      Sélectionner un partenaire
    </button>
  ),
}));
jest.mock('../components/agenda/RegistrationUI', () => ({

}));
jest.mock('../components/layout/ClubNav', () => ({
  ClubNav: () => null,
}));
jest.mock('../components/ui/Screen', () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('../components/ui/Icon', () => ({
  Icon: () => null,
}));

// StripePaymentStep — stub (évite de charger les libs Stripe)
jest.mock('../components/booking/StripePaymentStep', () => ({
  __esModule: true,
  default: ({ type, amountLabel }: { type: string; amountLabel: string }) => (
    <div data-testid="stripe-step" data-type={type} data-amount={amountLabel} />
  ),
}));

// lib helpers purs (tournoi)
jest.mock('../lib/tournament/tournament', () => ({
  waitlistPosition: () => null,
  // Consommé par lib/agenda/agendaShare (texte de partage), pas directement par la page.
  heroPlacesLabel: () => ({ text: 'Plus que 12 places', urgent: false }),
}));

// lib/chat/messages — openDm réel remplacé par un espion (comportement testé côté lib/messages.test.ts)
const openDm = jest.fn();
jest.mock('../lib/chat/messages', () => ({
  openDm: (...a: unknown[]) => openDm(...a),
  DM_ERRORS: { DM_DISABLED: "Ce joueur n'accepte pas les messages privés." },
}));

// --- Mocks API ---------------------------------------------------------------
const registerTournament = jest.fn();
const getTournament = jest.fn();
const getTournamentParticipants = jest.fn();
const getMyTournaments = jest.fn();
const getMyProfile = jest.fn();
const getMyClubMembership = jest.fn();
const contactTournamentReferee = jest.fn();
const getRefereeContact = jest.fn();
const getTournamentGroupChat = jest.fn();
const getTournamentDraw = jest.fn();
const getMyTournamentDraw = jest.fn();

jest.mock('../lib/api', () => ({
  api: {
    getTournament: (...a: unknown[]) => getTournament(...a),
    getTournamentParticipants: (...a: unknown[]) => getTournamentParticipants(...a),
    registerTournament: (...a: unknown[]) => registerTournament(...a),
    changeTournamentPartner: jest.fn(),
    cancelTournamentRegistration: jest.fn(),
    getMyTournaments: (...a: unknown[]) => getMyTournaments(...a),
    getMyProfile: (...a: unknown[]) => getMyProfile(...a),
    getMyClubMembership: (...a: unknown[]) => getMyClubMembership(...a),
    contactTournamentReferee: (...a: unknown[]) => contactTournamentReferee(...a),
    getRefereeContact: (...a: unknown[]) => getRefereeContact(...a),
    getTournamentGroupChat: (...a: unknown[]) => getTournamentGroupChat(...a),
    // Les deux lectures du tableau. Elles échouent par DÉFAUT, et c'est l'état NORMAL d'une
    // fiche avant le jour J : 404 tant que rien n'est lancé, 403 pour qui n'a pas de binôme
    // confirmé. Les suites qui veulent le tableau les remplacent au cas par cas.
    getTournamentDraw: (...a: unknown[]) => getTournamentDraw(...a),
    getMyTournamentDraw: (...a: unknown[]) => getMyTournamentDraw(...a),
    createRegistrationIntent: jest.fn().mockResolvedValue({
      clientSecret: 'cs_test_xxx',
      type: 'payment',
      stripeAccountId: null,
    }),
    confirmRegistrationPayment: jest.fn().mockResolvedValue({}),
  },
  assetUrl: (u: string | null) => u,
}));

jest.mock('../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: 'tok', ready: true }),
}));

jest.mock('../lib/club/ClubProvider', () => ({
  useClub: () => ({ club: { id: 'c1', name: 'Demo', slug: 'demo' } }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

// --- Fixture tournoi ---------------------------------------------------------
const baseTournament = {
  id: 't1',
  clubId: 'c1',
  clubSportId: 'cs-padel',
  name: 'Tournoi Test P100',
  category: 'P100',
  gender: 'MEN' as const,
  openToWomen: true,
  description: null,
  contactInfo: null,
  startTime: '2030-08-01T08:00:00.000Z',
  endTime: null,
  registrationDeadline: '2030-07-25T23:59:00.000Z',
  maxTeams: 16,
  entryFee: '15.00',
  requirePrepayment: true,
  status: 'PUBLISHED' as const,
  confirmedCount: 4,
  waitlistCount: 0,
  cardVersion: 'abc123def456',
  club: { slug: 'demo', name: 'Demo Club', timezone: 'Europe/Paris' },
  clubSport: { sport: { key: 'padel', name: 'Padel' } },
};

const baseReg = {
  id: 'r1',
  tournamentId: 't1',
  captainUserId: 'u1',
  partnerUserId: 'u2',
  status: 'CONFIRMED' as const,
  cancelledAt: null,
  createdAt: '',
  updatedAt: '',
};

async function renderPage(id = 't1') {
  // Render inside act(async) so React flushe les promesses de chargement chaînées
  // (getTournament/getMyProfile/…) en un seul passage act.
  await act(async () => {
    render(
      <ThemeProvider>
        <TournamentDetailClient id={id} />
      </ThemeProvider>,
    );
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  getTournament.mockResolvedValue(baseTournament);
  getTournamentParticipants.mockResolvedValue([]);
  getMyTournaments.mockResolvedValue([]);
  getMyProfile.mockResolvedValue({
    id: 'u1', firstName: 'Test', lastName: 'User', phone: '0600000000', sex: 'MALE',
    birthDate: null, avatarUrl: null, locale: null, isSuperAdmin: false,
    showInLeaderboard: false, autoMatchProposals: false, preferredSport: null,
  });
  getMyClubMembership.mockResolvedValue({ membershipNo: 'LIC123', status: 'ACTIVE', isSubscriber: false });
  getTournamentGroupChat.mockResolvedValue({ exists: false });
  // Avant le jour J : pas de tableau public (404), et rien à montrer au lecteur (403).
  // C'est l'état de loin le plus fréquent d'une fiche, donc le défaut de la suite.
  getTournamentDraw.mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
  getMyTournamentDraw.mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
  // Par défaut : la messagerie seule, comme pour tout hôte qui n'a rien réglé.
  getRefereeContact.mockResolvedValue({ messaging: true, phone: null, email: null });
});

// ============================================================================
describe('TournamentDetailPage — inscription payante (requirePrepayment)', () => {
  it('sans coéquipier, « S\'inscrire » dit pourquoi au lieu de ne rien faire', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));
    expect(await screen.findByText(/Choisissez d'abord votre coéquipier/)).toBeInTheDocument();
    expect(registerTournament).not.toHaveBeenCalled();
    // Choisir un coéquipier efface le message.
    fireEvent.click(await screen.findByTestId('select-partner'));
    expect(screen.queryByText(/Choisissez d'abord votre coéquipier/)).not.toBeInTheDocument();
  });

  it('affiche StripePaymentStep en mode payment quand le tournoi a une place libre', async () => {
    registerTournament.mockResolvedValue({
      registration: baseReg,
      payment: { mode: 'payment' },
    });

    await renderPage();

    // Sélectionner un partenaire (débloque le bouton S'inscrire)
    fireEvent.click(await screen.findByTestId('select-partner'));

    // Cliquer S'inscrire
    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));

    // Case CGV obligatoire avant que le formulaire de paiement n'apparaisse
    fireEvent.click(await screen.findByRole('checkbox'));

    // StripePaymentStep doit s'afficher avec le bon type et le bon montant
    const step = await screen.findByTestId('stripe-step');
    expect(step).toBeInTheDocument();
    expect(step).toHaveAttribute('data-type', 'payment');
    expect(step.getAttribute('data-amount')).toMatch(/15/);
  });

  it('affiche StripePaymentStep en mode setup (liste d\'attente) et la mention carte', async () => {
    registerTournament.mockResolvedValue({
      registration: { ...baseReg, status: 'WAITLISTED' as const },
      payment: { mode: 'setup' },
    });

    await renderPage();

    fireEvent.click(await screen.findByTestId('select-partner'));
    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));
    fireEvent.click(await screen.findByRole('checkbox'));

    const step = await screen.findByTestId('stripe-step');
    expect(step).toHaveAttribute('data-type', 'setup');

    // Texte explicatif liste d'attente
    expect(screen.getByText(/débitée seulement si une place se libère/i)).toBeInTheDocument();
  });

  it('suit le flux gratuit actuel (pas de StripePaymentStep) quand payment est null', async () => {
    registerTournament.mockResolvedValue({
      registration: baseReg,
      payment: null,
    });

    await renderPage();

    fireEvent.click(await screen.findByTestId('select-partner'));
    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));

    // Stripe ne doit pas s'afficher
    await waitFor(() => {
      expect(screen.queryByTestId('stripe-step')).not.toBeInTheDocument();
    });
    // Le flux actuel recharge le tournoi (load() appelé 2× : montage + après register)
    await waitFor(() => expect(getTournament).toHaveBeenCalledTimes(2));
  });
});

// ============================================================================
// Le lien nu part sans rien dire sur WhatsApp : la page doit transmettre un texte enrichi et
// une URL versionnée par l'état (sinon l'aperçu reste figé au premier partage).
describe('partage de la fiche', () => {
  it('transmet un texte enrichi et une URL versionnée', async () => {
    await renderPage();
    const share = await screen.findByTestId('share-actions');
    expect(share.getAttribute('data-text')).toContain('P100');
    expect(share.getAttribute('data-text')).toContain('Messieurs');
    expect(share.getAttribute('data-text')).toContain('Demo Club');
    expect(share.getAttribute('data-url')).toContain('/tournois/t1?s=abc123def456');
  });
});

// ============================================================================
// Gating du bouton : token + referee.contactable + inscription active. Le clic passe par la
// porte serveur (contactTournamentReferee) puis ouvre le DM avec un brouillon pré-rempli.
describe('contact du J/A', () => {
  const withReferee = { referee: { name: 'Julien Martin', contactable: true } };
  const myReg = { id: 'reg-1', status: 'CONFIRMED' as const, tournament: { id: 't1' } };

  it('inscrit + contactable → Contacter → porte serveur puis openDm (brouillon pré-rempli)', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([myReg]);
    contactTournamentReferee.mockResolvedValue({ id: 'conv-1', other: { userId: 'u-ref' } });

    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Contacter' }));

    await waitFor(() => expect(contactTournamentReferee).toHaveBeenCalledWith('t1', 'tok'));
    await waitFor(() => expect(openDm).toHaveBeenCalledWith('u-ref',
      expect.objectContaining({ draft: expect.stringContaining('Tournoi Test P100') })));
  });

  it('double-clic pendant la requête en vol → un seul appel (garde busy)', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([myReg]);
    let resolveContact: (v: { id: string; other: { userId: string } }) => void = () => {};
    contactTournamentReferee.mockReturnValue(new Promise((resolve) => { resolveContact = resolve; }));

    await renderPage();
    const btn = await screen.findByRole('button', { name: 'Contacter' });
    fireEvent.click(btn);
    fireEvent.click(btn); // la requête précédente n'a pas encore résolu

    expect(contactTournamentReferee).toHaveBeenCalledTimes(1);
    await act(async () => { resolveContact({ id: 'conv-1', other: { userId: 'u-ref' } }); });
    await waitFor(() => expect(openDm).toHaveBeenCalledTimes(1));
  });

  it('non inscrit → pas de bouton Contacter', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([]);
    await renderPage();
    await screen.findByTestId('tournament-hero');
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  it('J/A non contactable → pas de bouton, même inscrit', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, referee: { name: 'Julien Martin', contactable: false } });
    getMyTournaments.mockResolvedValue([myReg]);
    await renderPage();
    await screen.findByTestId('tournament-hero');
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  it('porte refusée → message lisible, jamais le code brut', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([myReg]);
    contactTournamentReferee.mockRejectedValue(new Error('REFEREE_NOT_CONTACTABLE'));

    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Contacter' }));

    expect(await screen.findByText(/n'est pas joignable/)).toBeInTheDocument();
    expect(openDm).not.toHaveBeenCalled();
  });

  // Relayé par MessagingService.getOrCreateConversation (ex. le J/A a supprimé son compte
  // RGPD entre le chargement de la fiche et le clic) — ne doit jamais fuiter le code brut.
  it('conversation introuvable (relayé par la messagerie) → message lisible, jamais le code brut', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([myReg]);
    contactTournamentReferee.mockRejectedValue(new Error('CONVERSATION_NOT_FOUND'));

    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Contacter' }));

    expect(await screen.findByText("Impossible d'ouvrir cette conversation.")).toBeInTheDocument();
    expect(screen.queryByText('CONVERSATION_NOT_FOUND')).not.toBeInTheDocument();
    expect(openDm).not.toHaveBeenCalled();
  });
});

// ============================================================================
// UN SEUL point de contact par lecteur : la tuile du hero porte le canal choisi par le J/A, et
// le contact du club (`contactInfo`) n'est qu'un REPLI. Avant le 2026-08-03 les deux
// cohabitaient, et `contactInfo` s'affichait même deux fois (paragraphe + carte d'inscription).
describe('un seul point de contact', () => {
  const withReferee = { referee: { name: 'Julien Martin', contactable: true } };
  const myReg = { id: 'reg-1', status: 'CONFIRMED' as const, tournament: { id: 't1' } };
  const CLUB = 'Renseignements au 05 61 00 00 00';

  it('les canaux ouverts sont transmis au hero, et le contact du club disparaît', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee, contactInfo: CLUB });
    getMyTournaments.mockResolvedValue([myReg]);
    getRefereeContact.mockResolvedValue({ messaging: true, phone: '06 12 34 56 78', email: 'ja@palova.fr' });

    await renderPage();

    await waitFor(() => expect(screen.getByTestId('tournament-hero'))
      .toHaveAttribute('data-contact', 'dm|06 12 34 56 78|ja@palova.fr'));
    expect(getRefereeContact).toHaveBeenCalledWith('t1', 'tok');
    expect(screen.queryByText(new RegExp(CLUB))).not.toBeInTheDocument();
  });

  it('J/A injoignable → repli sur le contact du club, aucun canal transmis', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee, contactInfo: CLUB });
    getMyTournaments.mockResolvedValue([myReg]);
    getRefereeContact.mockRejectedValue(new Error('REFEREE_NOT_CONTACTABLE'));

    await renderPage();

    expect(await screen.findByText(new RegExp(CLUB))).toBeInTheDocument();
    expect(screen.getByTestId('tournament-hero')).toHaveAttribute('data-contact', '');
  });

  // Un visiteur non inscrit ne déclenche même pas la lecture : la coordonnée ne doit jamais
  // quitter le serveur pour lui.
  it('non inscrit → aucune lecture du canal, et le contact du club reste affiché', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee, contactInfo: CLUB });
    getMyTournaments.mockResolvedValue([]);

    await renderPage();

    expect(await screen.findByText(new RegExp(CLUB))).toBeInTheDocument();
    expect(getRefereeContact).not.toHaveBeenCalled();
  });

  // Non-régression du doublon qui a déclenché cette feature.
  it('inscriptions closes → le contact du club n\'apparaît qu\'une seule fois', async () => {
    getTournament.mockResolvedValue({
      ...baseTournament, contactInfo: CLUB,
      registrationDeadline: '2020-01-01T00:00:00Z',
    });
    getMyTournaments.mockResolvedValue([myReg]);

    await renderPage();

    await screen.findByTestId('tournament-hero');
    expect(screen.getAllByText(new RegExp(CLUB))).toHaveLength(1);
  });

  // L'enrichissement échoue en silence : ce n'est pas une action de l'utilisateur, un bandeau
  // rouge sur une fiche saine serait un faux signal.
  it('échec de la lecture du canal → aucun bandeau d\'erreur', async () => {
    getTournament.mockResolvedValue({ ...baseTournament, ...withReferee });
    getMyTournaments.mockResolvedValue([myReg]);
    getRefereeContact.mockRejectedValue(new Error('BOOM'));

    await renderPage();

    await screen.findByTestId('tournament-hero');
    expect(screen.queryByText(/BOOM/)).not.toBeInTheDocument();
  });
});

// ============================================================================
// Groupe de discussion post-clôture (tâche 15) — n'apparaît que si le groupe existe déjà.
describe('groupe de discussion', () => {
  it('affiche le bouton "Groupe de discussion" si le groupe existe et l\'utilisateur est membre', async () => {
    getTournamentGroupChat.mockResolvedValue({ exists: true, id: 'gc1', closed: false, closedByName: null, messages: [] });

    await renderPage();

    expect(await screen.findByRole('button', { name: /groupe de discussion/i })).toBeInTheDocument();
  });

  it("rien si le groupe n'existe pas encore (avant clôture)", async () => {
    getTournamentGroupChat.mockResolvedValue({ exists: false });

    await renderPage();
    await screen.findByTestId('tournament-hero');

    expect(screen.queryByRole('button', { name: /groupe de discussion/i })).not.toBeInTheDocument();
  });
});

// Garde de montage (2026-09-23) : la page joueur doit monter SA coquille de papier et ses
// onglets refaits — un composant couvert de tests mais branché nulle part ne se voit pas.
describe('la page joueur monte sa coquille et ses onglets', () => {
  it('le papier du tournoi porte la page', async () => {
    await renderPage();
    expect(await screen.findByTestId('player-page')).toBeInTheDocument();
  });

  // 2026-09-29 : plus d'onglet « Paires » — la liste vit sous l'accueil ; et sans tableau, un
  // onglet seul ne mène nulle part, donc pas de barre.
  it('les paires sont sous l’accueil, sans onglet dédié ni barre à un seul onglet', async () => {
    await renderPage();
    expect(await screen.findByRole('region', { name: 'Paires inscrites' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Paires/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accueil' })).not.toBeInTheDocument();
  });
});
