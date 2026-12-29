/**
 * Tests — EventDetailPage — parcours d'inscription payante (Task 17)
 * Scope : StripePaymentStep rendu après register({ payment }), mode setup, flux libre inchangé.
 */
import type { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EventDetailClient } from '../app/events/[id]/EventDetailClient';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

// --- Navigation mock --------------------------------------------------------
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

// --- Composants lourds -------------------------------------------------------
jest.mock('../components/layout/ClubNav', () => ({ ClubNav: () => null }));
jest.mock('../components/ui/Screen', () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('../components/ui/atoms', () => ({
  Btn: ({ onClick, children, disabled }: { onClick?: () => void; children: React.ReactNode; disabled?: boolean }) => (
    <button onClick={onClick} disabled={disabled}>{children}</button>
  ),
}));
jest.mock('../components/ui/Icon', () => ({ Icon: () => null }));
// Le hero est stubbé, mais il porte l'action « Contacter » de la rangée « Organisateur » :
// on rejoue juste ce bouton, sinon aucun test ne peut atteindre ce chemin.
jest.mock('../components/agenda/ActivityHero', () => ({
  ActivityHero: ({ host }: { host?: { onContact?: () => void } | null }) => (
    <div data-testid="agenda-hero">
      {host?.onContact && <button onClick={host.onContact}>Contacter</button>}
    </div>
  ),
}));
jest.mock('../components/agenda/RegistrationUI', () => ({

  RegistrationStatus: ({ confirmed }: { confirmed: boolean }) => (
    <div data-testid="reg-status">{confirmed ? 'Confirmé' : 'En attente'}</div>
  ),
  RegistrationCard: ({ confirmed, action, note }: { confirmed: boolean; action?: ReactNode; note?: ReactNode }) => (
    <div data-testid="reg-card">
      <div data-testid="reg-status">{confirmed ? 'Confirmé' : 'En attente'}</div>
      {action}
      {note}
    </div>
  ),
  LeaveButton: ({ onClick, label }: { onClick: () => void; label: string }) => (
    <button onClick={onClick}>{label}</button>
  ),
}));
// Stub porteur : la PAGE est responsable de CE qu'elle transmet au partage (texte enrichi,
// URL versionnée). Le comportement du bouton est couvert par ShareActions.test.tsx.
jest.mock('../components/tournament/ShareActions', () => ({
  ShareActions: ({ shareUrl, shareText }: { shareUrl?: string; shareText?: string }) => (
    <div data-testid="share-actions" data-url={shareUrl ?? ''} data-text={shareText ?? ''} />
  ),
}));
jest.mock('../components/events/ParticipantsGrid', () => ({ ParticipantsGrid: () => null }));

// StripePaymentStep — stub
jest.mock('../components/booking/StripePaymentStep', () => ({
  __esModule: true,
  default: ({ type, amountLabel }: { type: string; amountLabel: string }) => (
    <div data-testid="stripe-step" data-type={type} data-amount={amountLabel} />
  ),
}));

// Lib helpers purs
jest.mock('../lib/events/events', () => ({
  KIND_LABEL: { MELEE: 'Mêlée', STAGE: 'Stage', SOIREE: 'Soirée', INITIATION: 'Initiation', AUTRE: 'Autre' },
}));
jest.mock('../lib/tournament/tournament', () => ({
  fillRatio: () => 0.25,
  formatDateShortTimeRange: () => '01/08/2030',
  formatDateTimeShort: () => '25/07/2030 23:59',
  heroPlacesLabel: () => ({ text: 'places libres', urgent: false }),
  waitlistPosition: () => null,
}));

// --- Mocks API ---------------------------------------------------------------
const registerEvent = jest.fn();
const getEvent = jest.fn();
const getEventParticipants = jest.fn();
const getMyEvents = jest.fn();
const getEventGroupChat = jest.fn();
const contactEventOrganizer = jest.fn();
const getOrganizerContact = jest.fn();

jest.mock('../lib/api', () => ({
  api: {
    contactEventOrganizer: (...a: unknown[]) => contactEventOrganizer(...a),
    getOrganizerContact: (...a: unknown[]) => getOrganizerContact(...a),
    getEvent: (...a: unknown[]) => getEvent(...a),
    getEventParticipants: (...a: unknown[]) => getEventParticipants(...a),
    registerEvent: (...a: unknown[]) => registerEvent(...a),
    cancelEventRegistration: jest.fn(),
    getMyEvents: (...a: unknown[]) => getMyEvents(...a),
    getMyProfile: jest.fn().mockResolvedValue({ id: 'me' }),
    getEventGroupChat: (...a: unknown[]) => getEventGroupChat(...a),
    createRegistrationIntent: jest.fn().mockResolvedValue({
      clientSecret: 'cs_test_ev',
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
  useClub: () => ({ club: { id: 'c1', name: 'Demo', slug: 'demo' }, loading: false }),
}));

// --- Fixture event -----------------------------------------------------------
const baseEvent = {
  id: 'ev1',
  clubId: 'c1',
  name: 'Mêlée Test',
  kind: 'MELEE' as const,
  description: null,
  startTime: '2030-08-01T08:00:00.000Z',
  endTime: null,
  registrationDeadline: '2030-07-25T23:59:00.000Z',
  capacity: 16,
  price: '10.00',
  requirePrepayment: true,
  memberOnly: false,
  status: 'PUBLISHED' as const,
  confirmedCount: 4,
  waitlistCount: 0,
  clubSportId: null,
  cardVersion: 'evt123456789',
  club: { slug: 'demo', name: 'Demo Club', timezone: 'Europe/Paris' },
};

const baseReg = { id: 'r1', eventId: 'ev1', userId: 'u1', status: 'CONFIRMED' as const };

function renderPage() {
  return render(
    <ThemeProvider>
      <EventDetailClient id="ev1" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  getEvent.mockResolvedValue(baseEvent);
  getEventParticipants.mockResolvedValue([]);
  getMyEvents.mockResolvedValue([]);
  getEventGroupChat.mockResolvedValue({ exists: false });
  // Par défaut : la messagerie seule, comme pour tout hôte qui n'a rien réglé.
  getOrganizerContact.mockResolvedValue({ messaging: true, phone: null, email: null });
});

// ============================================================================
describe('EventDetailPage — inscription payante (requirePrepayment)', () => {
  it('affiche StripePaymentStep en mode payment quand l\'event a une place libre', async () => {
    registerEvent.mockResolvedValue({
      registration: baseReg,
      payment: { mode: 'payment' },
    });

    renderPage();

    // Le bouton S'inscrire apparaît une fois l'event chargé
    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));

    // Case CGV obligatoire avant que le formulaire de paiement n'apparaisse
    fireEvent.click(await screen.findByRole('checkbox'));

    const step = await screen.findByTestId('stripe-step');
    expect(step).toBeInTheDocument();
    expect(step).toHaveAttribute('data-type', 'payment');
    expect(step.getAttribute('data-amount')).toMatch(/10/);
  });

  it('affiche StripePaymentStep en mode setup (liste d\'attente) avec la mention carte', async () => {
    // Event complet → liste d'attente
    getEvent.mockResolvedValue({ ...baseEvent, confirmedCount: 16 });
    registerEvent.mockResolvedValue({
      registration: { ...baseReg, status: 'WAITLISTED' as const },
      payment: { mode: 'setup' },
    });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Rejoindre/i }));
    fireEvent.click(await screen.findByRole('checkbox'));

    const step = await screen.findByTestId('stripe-step');
    expect(step).toHaveAttribute('data-type', 'setup');
    expect(screen.getByText(/débitée seulement si une place se libère/i)).toBeInTheDocument();
  });

  it('suit le flux gratuit actuel (pas de StripePaymentStep) quand payment est null', async () => {
    registerEvent.mockResolvedValue({
      registration: baseReg,
      payment: null,
    });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /inscrire/i }));

    // Pas de Stripe
    await waitFor(() => {
      expect(screen.queryByTestId('stripe-step')).not.toBeInTheDocument();
    });
    // L'event est rechargé (load() : montage + après register)
    await waitFor(() => expect(getEvent).toHaveBeenCalledTimes(2));
  });
});

// ============================================================================
// Groupe de discussion post-clôture (tâche 15) — n'apparaît que si le groupe existe déjà.
describe('groupe de discussion', () => {
  it('affiche le bouton "Groupe de discussion" si le groupe existe et l\'utilisateur est membre', async () => {
    getEventGroupChat.mockResolvedValue({ exists: true, id: 'gc1', closed: false, closedByName: null, messages: [] });

    renderPage();

    expect(await screen.findByRole('button', { name: /groupe de discussion/i })).toBeInTheDocument();
  });

  it("rien si le groupe n'existe pas encore (avant clôture)", async () => {
    getEventGroupChat.mockResolvedValue({ exists: false });

    renderPage();
    await screen.findByTestId('agenda-hero');

    expect(screen.queryByRole('button', { name: /groupe de discussion/i })).not.toBeInTheDocument();
  });
});

// ============================================================================
// Contacter l'organisateur — les codes serveur doivent tous être traduits. Cas concret :
// l'organisateur d'une mêlée s'y inscrit pour jouer, voit donc son propre bouton « Contacter ».
describe('contacter l’organisateur — traduction des codes serveur', () => {
  const withOrganizer = {
    ...baseEvent,
    requirePrepayment: false,
    organizer: { name: 'Léa Girard', contactable: true },
  };

  beforeEach(() => {
    getEvent.mockResolvedValue(withOrganizer);
    getMyEvents.mockResolvedValue([{ ...baseReg, event: withOrganizer }]);
  });

  it('CANNOT_MESSAGE_SELF affiche un libellé français, pas le code brut', async () => {
    contactEventOrganizer.mockRejectedValue(new Error('CANNOT_MESSAGE_SELF'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Contacter' }));

    expect(await screen.findByText('Vous ne pouvez pas vous écrire à vous-même.')).toBeInTheDocument();
    expect(screen.queryByText('CANNOT_MESSAGE_SELF')).not.toBeInTheDocument();
  });

  it('CONVERSATION_NOT_FOUND affiche un libellé français, pas le code brut', async () => {
    contactEventOrganizer.mockRejectedValue(new Error('CONVERSATION_NOT_FOUND'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Contacter' }));

    expect(await screen.findByText("Impossible d'ouvrir cette conversation.")).toBeInTheDocument();
    expect(screen.queryByText('CONVERSATION_NOT_FOUND')).not.toBeInTheDocument();
  });
});

// ============================================================================
// Le lien nu part sans rien dire sur WhatsApp : la page doit transmettre un texte enrichi et
// une URL versionnée par l'état (sinon l'aperçu reste figé au premier partage).
describe('partage de la fiche', () => {
  it("transmet le type de l'event et une URL versionnée", async () => {
    renderPage();
    const share = await screen.findByTestId('share-actions');
    expect(share.getAttribute('data-text')).toContain('Mêlée');
    expect(share.getAttribute('data-text')).toContain('Demo Club');
    expect(share.getAttribute('data-url')).toContain('/events/ev1?s=evt123456789');
  });
});
