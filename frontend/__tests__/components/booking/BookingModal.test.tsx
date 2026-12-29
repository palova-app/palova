import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import BookingModal from '../../../components/booking/BookingModal';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api, TimeSlot } from '../../../lib/api';

// L'écran de succès monte le bloc d'organisation (ReservationPlayersInline), qui lit le router.
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

let mockClub: { levelSystemEnabled?: boolean } | null = null;
jest.mock('../../../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'club-demo', club: mockClub, loading: false }),
}));

jest.mock('../../../lib/api', () => ({
  api: {
    holdSlot:           jest.fn(),
    confirmReservation: jest.fn(),
    cancelReservation:  jest.fn(),
    applyHoldSetup:     jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }),
    searchClubMembers:  jest.fn(),
    listClubFriends:    jest.fn().mockResolvedValue([]),
    getMyReservations:  jest.fn().mockResolvedValue([]),
    getMyRating:        jest.fn().mockResolvedValue(null),
    getMyProfile:       jest.fn().mockResolvedValue({ id: 'user-1', firstName: 'Alice', lastName: 'Org', avatarUrl: null }),
    getClubPage:        jest.fn().mockResolvedValue({}),
    updateMyProfile:    jest.fn().mockResolvedValue({}),
    setMyReservationSlot: jest.fn().mockResolvedValue({ id: 'res-1' }),
  },
  assetUrl: (u: string | null) => u,
}));

const mockSlot: TimeSlot = {
  startTime: '2025-06-15T06:00:00.000Z',
  endTime:   '2025-06-15T07:00:00.000Z',
  available: true, price: '25', offPeak: false,
};

function renderModal(overrides: Partial<React.ComponentProps<typeof BookingModal>> = {}) {
  return render(
    <ThemeProvider>
      <BookingModal slot={mockSlot} resourceId="court-1" price="25" duration={60}
        token="jwt-token" onClose={jest.fn()} onConfirmed={jest.fn()} {...overrides} />
    </ThemeProvider>
  );
}

describe('BookingModal — page unique', () => {
  beforeEach(() => {
    jest.clearAllMocks(); mockClub = null; localStorage.clear();
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '25' });
    (api.confirmReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CONFIRMED' });
    (api.cancelReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CANCELLED' });
    (api.applyHoldSetup as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING' });
    (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'user-1', firstName: 'Alice', lastName: 'Org', avatarUrl: null });
  });

  // Un test à faux timers qui meurt (timeout, assertion) n'exécute pas son `useRealTimers()` de
  // fin de corps : les faux timers FUIENT alors sur tous les tests suivants du fichier, dont les
  // promesses ne se résolvent plus — un échec repeint la moitié de la suite en rouge et masque la
  // vraie cause. Le rétablissement appartient donc au cycle, pas au corps du test.
  afterEach(() => { jest.useRealTimers(); });

  it('nomme le dialogue, garde Tab à l’intérieur et rend le focus à la fermeture', async () => {
    const user = userEvent.setup();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = renderModal();
    await screen.findByText(/Créneau bloqué/);
    const dialog = screen.getByRole('dialog', { name: 'Réserver un créneau' });
    expect(dialog).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    for (let step = 0; step < 12; step++) {
      await user.tab({ shift: step >= 6 });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    unmount();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).not.toBe('hidden');
    opener.remove();
  });

  it('en dev (StrictMode, double montage) : atteint « held » avec un seul hold, sans auto-annulation', async () => {
    render(
      <StrictMode>
        <ThemeProvider>
          <BookingModal slot={mockSlot} resourceId="court-1" price="25" duration={60}
            token="jwt-token" onClose={jest.fn()} onConfirmed={jest.fn()} />
        </ThemeProvider>
      </StrictMode>
    );
    expect(await screen.findByText(/Créneau bloqué/)).toBeInTheDocument();
    expect(api.holdSlot).toHaveBeenCalledTimes(1);          // un seul hold malgré le double montage
    expect(api.cancelReservation).not.toHaveBeenCalled();    // pas d'auto-annulation
  });

  it('reprend une proposition sans recréer un hold et conserve son échéance', async () => {
    renderModal({initialReservation: {id:'offer-1',status:'PENDING',totalPrice:'25'} as never, initialExpiresAt:new Date(Date.now()+90_000).toISOString()});
    expect(await screen.findByText(/Créneau bloqué/)).toBeInTheDocument();
    expect(api.holdSlot).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', {name:/Confirmer la réservation/}));
    await waitFor(() => expect(api.confirmReservation).toHaveBeenCalledWith('offer-1','jwt-token',undefined));
  });

  it('bloque le créneau dès l ouverture (sans interaction)', async () => {
    renderModal();
    await waitFor(() => expect(api.holdSlot).toHaveBeenCalledWith(
      { resourceId: 'court-1', startTime: mockSlot.startTime, endTime: mockSlot.endTime },
      'jwt-token',
    ));
    expect(await screen.findByText(/Créneau bloqué/)).toBeInTheDocument();
  });

  it('affiche un message d erreur si le hold échoue', async () => {
    (api.holdSlot as jest.Mock).mockRejectedValue(new Error('SLOT_ALREADY_HELD'));
    renderModal();
    expect(await screen.findByText(/vient d'être pris/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fermer/ })).toBeInTheDocument();
  });

  it('confirme (régler au club) → succès dans la feuille, puis « Terminé » → onConfirmed', async () => {
    const onConfirmed = jest.fn();
    renderModal({ onConfirmed });
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer la réservation/ }));
    await waitFor(() => expect(api.confirmReservation).toHaveBeenCalledWith('res-1', 'jwt-token', undefined));
    expect(await screen.findByText(/Réservation confirmée/)).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Terminé/ }));
    expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({ id: 'res-1' }), undefined);
    expect(api.cancelReservation).not.toHaveBeenCalled();
  });

  it('après confirmation, le backdrop vaut « Terminé » (aucune annulation)', async () => {
    const onConfirmed = jest.fn(); const onClose = jest.fn();
    const { container } = renderModal({ onConfirmed, onClose });
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer la réservation/ }));
    await screen.findByText(/Réservation confirmée/);
    // L'overlay est le 1er enfant du conteneur racine fixe, avant la feuille (il porte le onClick).
    const backdrop = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(onConfirmed).toHaveBeenCalled();
    expect(api.cancelReservation).not.toHaveBeenCalled();
  });

  it('fermer annule le hold', async () => {
    const onClose = jest.fn();
    renderModal({ onClose });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Abandonner|Fermer|Annuler/ }));
    await waitFor(() => expect(api.cancelReservation).toHaveBeenCalledWith('res-1', 'jwt-token'));
    expect(onClose).toHaveBeenCalled();
  });

  // Échap vaut exactement le clic sur le fond : même geste « je sors », donc mêmes conséquences
  // dans chacune des deux phases. Sans lui, la seule sortie au clavier était la tabulation
  // jusqu'à « Abandonner » (WCAG 2.1.2).
  describe('Échap ferme la fenêtre', () => {
    it('pendant le blocage → libère le créneau et ferme', async () => {
      const onClose = jest.fn();
      renderModal({ onClose });
      await screen.findByText(/Créneau bloqué/);
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(api.cancelReservation).toHaveBeenCalledWith('res-1', 'jwt-token'));
      expect(onClose).toHaveBeenCalled();
    });

    it('après confirmation → vaut « Terminé », et n annule RIEN', async () => {
      const onConfirmed = jest.fn(); const onClose = jest.fn();
      renderModal({ onConfirmed, onClose });
      fireEvent.click(await screen.findByRole('button', { name: /Confirmer la réservation/ }));
      await screen.findByText(/Réservation confirmée/);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onConfirmed).toHaveBeenCalled();
      expect(api.cancelReservation).not.toHaveBeenCalled();
    });

    it('une autre touche ne ferme pas', async () => {
      const onClose = jest.fn();
      renderModal({ onClose });
      await screen.findByText(/Créneau bloqué/);
      fireEvent.keyDown(window, { key: 'a' });
      expect(onClose).not.toHaveBeenCalled();
      expect(api.cancelReservation).not.toHaveBeenCalled();
    });
  });

  it('affiche le bloc conditions d annulation (sans case)', async () => {
    renderModal({ cancellationCutoffHours: 24, refundOnCancelWithinCutoff: false });
    expect(await screen.findByText(/Conditions d'annulation/)).toBeInTheDocument();
    expect(screen.getByText(/24\s*h avant le début/)).toBeInTheDocument();
  });

  it('le timer expiré bascule en erreur', async () => {
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '25' });
    jest.useFakeTimers();
    renderModal();
    // Attendre que le hold résout et que le composant passe en phase 'held'
    await waitFor(() => expect(screen.getByText(/Créneau bloqué/)).toBeInTheDocument());
    // Épuiser les 300 ticks du compte à rebours : chaque setTimeout de 1 s est chaîné,
    // on avance par petits blocs enveloppés dans act() pour que React traite les updates.
    for (let i = 0; i < 301; i++) {
      await act(async () => { jest.advanceTimersByTime(1000); });
    }
    expect(screen.getByText(/expiré/)).toBeInTheDocument();
    // 301 tours d'`act()` asynchrone dépassent les 5 s par défaut de Jest — le test n'attend rien,
    // il est simplement long. Le timeout est donc explicite (l'`afterEach` rend les vrais timers).
  }, 30000);

  it('payer en ligne affiche la part par personne (7,50€ = 30€ / 4)', async () => {
    // capacityFor('padel', 'double') === 4  →  30 € ÷ 4 = 7,50 €. Le nouveau flux n'a plus de
    // bouton « Valider le paiement » : la part s'affiche dans l'avenue (et sur le bouton Stripe « Payer »).
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '30' });
    renderModal({ slot: { ...mockSlot, price: '30' }, slug: 'club-demo', maxPlayers: 4,
      format: 'double', sportKey: 'padel', price: '30', stripeActive: true });
    // Paiement en ligne possible → avenues affichées directement ; on choisit « Payer en ligne ».
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Payer en ligne/ }));
    // Regex avec « : » pour cibler « Votre part : 7,50€ » précisément.
    expect(screen.getByText(/Votre part :/)).toBeInTheDocument();
    expect(screen.getAllByText(/7,50/).length).toBeGreaterThan(0);
  });

  it('ne ré-annule pas la résa après une confirmation réussie au démontage', async () => {
    const onConfirmed = jest.fn();
    const { unmount } = renderModal({ onConfirmed });
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer la réservation/ }));
    // La feuille bascule sur l'écran de succès (la résa est confirmée, settled).
    await screen.findByText(/Réservation confirmée/);
    unmount();
    expect(api.cancelReservation).not.toHaveBeenCalled();
  });

  it('empreinte requise MAIS carte déjà sur fichier : confirme direct (pas de CGV, pas d étape Stripe)', async () => {
    const onConfirmed = jest.fn();
    renderModal({ requireCardFingerprint: true, hasCardOnFile: true, onConfirmed });
    const confirmBtn = await screen.findByRole('button', { name: /Confirmer la réservation/ });
    // Pas de réenregistrement de carte → pas de case CGV.
    expect(screen.queryByRole('checkbox', { name: /conditions générales/i })).toBeNull();
    fireEvent.click(confirmBtn);
    // Confirme directement, sans paymentSource (pas d'étape Stripe).
    await waitFor(() => expect(api.confirmReservation).toHaveBeenCalledWith('res-1', 'jwt-token', undefined));
    // La feuille bascule sur l'écran de succès ; onConfirmed n'est émis qu'au « Terminé ».
    fireEvent.click(await screen.findByRole('button', { name: /Terminé/ }));
    expect(onConfirmed).toHaveBeenCalled();
  });

  it('annonce le reste dû et la responsabilité du titulaire (2026-08-12)', async () => {
    // Terrain 25 €, capacité par défaut 4 (aucun sportKey/format) ⇒ part 6,25 €. Porte-monnaie
    // à 50 € : couvre la part, mais 25 − 6,25 = 18,75 € restent dus au club.
    renderModal({
      packages: [{
        id: 'p1', kind: 'WALLET', creditsTotal: null, creditsRemaining: null,
        amountTotal: '50.00', amountRemaining: '50.00', purchasedAt: '2026-06-01T00:00:00Z',
        expiresAt: null, template: { name: 'Porte-monnaie', sportKeys: [] },
      }],
    });
    fireEvent.click(await screen.findByRole('button', { name: /changer/i }));
    fireEvent.click(screen.getByRole('button', { name: /Porte-monnaie/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmer/ }));
    // Le montant est dans un <b>, scindant le texte en plusieurs nœuds — deux requêtes distinctes.
    expect(await screen.findByText('18,75€')).toBeInTheDocument();
    expect(screen.getByText(/à régler au club — vous en êtes responsable/i)).toBeInTheDocument();
  });

  it("n'annonce rien quand le porte-monnaie règle toute la partie", async () => {
    renderModal({
      packages: [{
        id: 'p1', kind: 'WALLET', creditsTotal: null, creditsRemaining: null,
        amountTotal: '50.00', amountRemaining: '50.00', purchasedAt: '2026-06-01T00:00:00Z',
        expiresAt: null, template: { name: 'Porte-monnaie', sportKeys: [] },
      }],
    });
    fireEvent.click(await screen.findByRole('button', { name: /changer/i }));
    fireEvent.click(screen.getByRole('button', { name: /Porte-monnaie/ }));
    fireEvent.click(screen.getByRole('button', { name: /Toute la partie/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmer/ }));
    await screen.findByText(/Réservation confirmée/);
    expect(screen.queryByText(/il reste/i)).not.toBeInTheDocument();
  });

});

// Rattrapage du côté de jeu — c'est le tunnel de l'ORGANISATEUR, celui dont la place était
// jusqu'ici toujours « G » faute d'avoir jamais été interrogé. ⚠️ Depuis le 2026-08-16 la
// question ne se pose PLUS avant de payer : elle est passée à l'écran de succès, où l'on
// organise la partie et où le mini-terrain montre le déplacement.
describe('BookingModal — le côté de jeu ne bloque plus la confirmation (2026-08-16)', () => {
  beforeEach(() => {
    jest.clearAllMocks(); mockClub = null; localStorage.clear();
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '25' });
    (api.confirmReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CONFIRMED' });
    (api.cancelReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CANCELLED' });
    (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'user-1', firstName: 'Alice', lastName: 'Org', avatarUrl: null });
    (api.updateMyProfile as jest.Mock).mockResolvedValue({});
    (api.setMyReservationSlot as jest.Mock).mockResolvedValue({ id: 'res-1' });
    // La question vit dans la liste des réglages de partie de l'écran de succès : sans résa
    // rechargée, cette liste n'est pas montée (repli « Gérer ma réservation ») et la question
    // n'a nulle part où s'afficher.
    (api.getMyReservations as jest.Mock).mockResolvedValue([{
      id: 'res-1', startTime: mockSlot.startTime, endTime: mockSlot.endTime, status: 'CONFIRMED', totalPrice: '25',
      resource: { id: 'court-1', name: 'Court 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Club', slug: 'club-demo', timezone: 'Europe/Paris' } },
      capacity: 4, visibility: 'PRIVATE',
      participants: [{ id: 'p1', userId: 'user-1', isOrganizer: true, firstName: 'Alice', lastName: 'Org', avatarUrl: null }],
    }]);
  });
  afterEach(() => { jest.useRealTimers(); });

  // ⚠️ `slug` est indispensable : sans hôte club, l'écran de succès ne monte pas son bloc
  // d'organisation — donc pas la question non plus, et les assertions négatives seraient vides.
  const padel = { slug: 'club-demo', sportKey: 'padel', maxPlayers: 4, format: 'double' as const };

  it('confirme du premier coup, sans jamais poser la question dans le tunnel', async () => {
    renderModal({ ...padel, viewerPlayingSide: null });
    await screen.findByText(/Créneau bloqué/);
    expect(screen.queryByText(/De quel côté jouez-vous/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await waitFor(() => expect(api.confirmReservation).toHaveBeenCalled());
    // Rien n'a été écrit avant la confirmation : le choix se fait après, à l'écran de succès.
    expect(api.updateMyProfile).not.toHaveBeenCalled();
    expect(api.setMyReservationSlot).not.toHaveBeenCalled();
  });

  it('pose la question sur l écran de succès (padel, côté non déclaré)', async () => {
    renderModal({ ...padel, viewerPlayingSide: null });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await screen.findByText(/Réservation confirmée/);
    expect(await screen.findByText(/De quel côté jouez-vous/i)).toBeInTheDocument();
  });

  it("ne demande rien sur un créneau qui n'est pas du padel", async () => {
    renderModal({ slug: 'club-demo', sportKey: 'tennis', maxPlayers: 2, viewerPlayingSide: null });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await screen.findByText(/Réservation confirmée/);
    await screen.findByText(/Organisez votre partie/i);
    expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
  });

  it('ne demande rien à un joueur qui a déjà déclaré son côté', async () => {
    renderModal({ ...padel, viewerPlayingSide: 'LEFT' });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await screen.findByText(/Réservation confirmée/);
    await screen.findByText(/Organisez votre partie/i);
    expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
  });

  it("ne demande rien tant que le côté du viewer n'est pas connu (undefined)", async () => {
    renderModal({ ...padel });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await screen.findByText(/Réservation confirmée/);
    await screen.findByText(/Organisez votre partie/i);
    expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
  });
});
