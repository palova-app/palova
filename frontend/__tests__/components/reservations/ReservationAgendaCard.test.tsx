import { render, screen, fireEvent } from '@testing-library/react';
import { ReservationAgendaCard } from '../../../components/reservations/ReservationAgendaCard';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { ACCENTS } from '../../../lib/theme/theme';
import { MyReservation } from '../../../lib/api';

// La carte embarque ReservationPlayersInline, qui ouvre une conversation en mobile
// (openDm → router.push) : sans contexte App Router, `useRouter` lève un invariant.
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const clubVal: { club: { levelSystemEnabled?: boolean } | null } = { club: { levelSystemEnabled: true } };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    addReservationPlayer: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    removeReservationPlayer: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    setReservationTeams: jest.fn().mockResolvedValue({ id: 'r1', capacity: 4, participants: [] }),
    searchClubMembers: jest.fn().mockResolvedValue([]),
    listClubFriends: jest.fn().mockResolvedValue([]),
    setReservationVisibility: jest.fn().mockResolvedValue({ id: 'r1', visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null }),
    // ⚠️ Depuis le 2026-09-05, les réglages d'une partie ouverte sont affichés SANS pliage : le
    // sexe du viewer (qui grise « Féminine ») est donc demandé dès qu'une carte d'agenda porte une
    // partie ouverte de padel, sans plus attendre un tap. Absent du faux module, il faisait tomber
    // la carte entière.
    getMyProfile: jest.fn().mockResolvedValue({ id: 'u1', sex: null }),
  },
}));

const now = Date.now();
const future = new Date(now + 48 * 3600e3).toISOString();
const futureEnd = new Date(now + 48 * 3600e3 + 3600e3).toISOString();
const past = new Date(now - 48 * 3600e3).toISOString();
const pastEnd = new Date(now - 48 * 3600e3 + 3600e3).toISOString();

function mkRes(over: Record<string, unknown> = {}): MyReservation {
  return {
    id: 'r1', startTime: future, endTime: futureEnd, status: 'CONFIRMED', totalPrice: '25',
    viewerIsOrganizer: true,
    resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Padel Arena', slug: 'demo', timezone: 'Europe/Paris' } },
    capacity: 4,
    participants: [
      { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
    ],
    ...over,
  } as MyReservation;
}

function renderCard(over: Partial<React.ComponentProps<typeof ReservationAgendaCard>> = {}) {
  return render(
    <ThemeProvider>
      <ReservationAgendaCard
        reservation={mkRes()} past={false} token="abc" now={now}
        onCancel={jest.fn()} onPlayersChanged={jest.fn()} onOpenChat={jest.fn()}
        {...over}
      />
    </ThemeProvider>,
  );
}

describe('ReservationAgendaCard', () => {
  // Le rétablissement appartient au cycle, pas au corps du test.
  afterEach(() => { clubVal.club = { levelSystemEnabled: true }; });

  it('à venir, privée : chip "N places", Annuler actif, pas de Discuter/Partager', () => {
    renderCard();
    expect(screen.getByText('3 places')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Discuter/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Partager/ })).not.toBeInTheDocument();
  });

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
  // encore — pour verrouiller qu'il n'est plus jamais préféré au nom.
  it('affiche le nom du participant même quand le payload porte un pseudo', () => {
    // past: true → bascule sur le bloc participants en lecture seule (MatchTeams),
    // pas ReservationPlayersInline (organisateur, résa à venir).
    renderCard({ past: true, reservation: mkRes({ startTime: past, endTime: pastEnd, participants: [
      { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
      { id: 'p2', userId: 'u2', isOrganizer: false, firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo', avatarUrl: null },
    ] }) });
    expect(screen.getByText('Jean Dupont')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
  });

  it('complet : chip "Complet"', () => {
    const full = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, userId: `u${i}`, isOrganizer: i === 0, firstName: 'P', lastName: `${i}`, avatarUrl: null }));
    renderCard({ reservation: mkRes({ participants: full }) });
    expect(screen.getByText('Complet')).toBeInTheDocument();
  });

  it('passée : pas de chip de places', () => {
    renderCard({ reservation: mkRes({ startTime: past, endTime: pastEnd }), past: true });
    expect(screen.queryByText(/^\d+ places?$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Complet')).not.toBeInTheDocument();
  });

  it('partie ouverte publique à venir : chip niveau + Discuter (appelle onOpenChat) + Partager', () => {
    const onOpenChat = jest.fn();
    renderCard({
      reservation: mkRes({ visibility: 'PUBLIC', targetLevelMin: 4.2, targetLevelMax: 6.8 }),
      onOpenChat,
    });
    // ⚠️ `selector: 'span'` vise LA CHIP du billet. Depuis le 2026-09-05, l'organisateur d'une
    // partie ouverte porte aussi une PASTILLE de réglage qui affiche la même fourchette (bouton),
    // et une requête nue trouve les deux. La redondance est assumée : la chip est servie à tous
    // les participants, la pastille au seul organisateur.
    expect(screen.getByText('Niveau 4,2 à 6,8', { selector: 'span' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Discuter/ }));
    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
    expect(screen.getByRole('button', { name: /Partager/ })).toBeInTheDocument();
  });

  // Le billet d'agenda était la dernière surface de « Mon agenda » à porter une fourchette :
  // la page calculait pourtant déjà son `levelEnabled` (onglet Matchs, « Saisir le résultat »),
  // seule cette chip avait été oubliée. Le composant lit désormais le club lui-même.
  it('club à niveau désactivé : aucune chip de fourchette sur le billet', () => {
    clubVal.club = { levelSystemEnabled: false };
    renderCard({ reservation: mkRes({ visibility: 'PUBLIC', targetLevelMin: 4.2, targetLevelMax: 6.8 }) });
    expect(screen.queryByText('Niveau 4,2 à 6,8')).not.toBeInTheDocument();
    // Le reste du billet est intact.
    expect(screen.getByRole('button', { name: /Partager/ })).toBeInTheDocument();
  });

  it('partie privée : pas de Discuter/Partager même à venir', () => {
    renderCard({ reservation: mkRes({ visibility: 'PRIVATE' }) });
    expect(screen.queryByRole('button', { name: /Discuter/ })).not.toBeInTheDocument();
  });

  it('sans token : pas de Discuter/Partager même publique', () => {
    renderCard({ reservation: mkRes({ visibility: 'PUBLIC' }), token: null });
    expect(screen.queryByRole('button', { name: /Discuter/ })).not.toBeInTheDocument();
  });

  it('passée, résultat déjà enregistré : libellé de statut, pas de bouton Saisir le résultat', () => {
    renderCard({
      reservation: mkRes({ startTime: past, endTime: pastEnd }), past: true,
      existingMatchStatus: 'CONFIRMED', canRecord: () => false,
    });
    expect(screen.getByText('Résultat enregistré')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Saisir le résultat/ })).not.toBeInTheDocument();
  });

  it('passée, saisie possible : bouton Saisir le résultat déclenche onRecordResult', () => {
    const onRecordResult = jest.fn();
    renderCard({
      reservation: mkRes({ startTime: past, endTime: pastEnd }), past: true,
      canRecord: () => true, onRecordResult,
    });
    fireEvent.click(screen.getByRole('button', { name: /Saisir le résultat/ }));
    expect(onRecordResult).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('affiche le chip sport quand showSport', () => {
    renderCard({ showSport: true });
    expect(screen.getByText('Padel')).toBeInTheDocument();
  });

  it('showDate : une ligne jour + durée apparaît sous l’horaire (utilisé par la vue liste, pas le Calendrier)', () => {
    renderCard({ showDate: true });
    // Format « jeu. 26 juil. · 1 h » — le jour exact dépend de Date.now(), on vérifie le motif.
    expect(screen.getByText(/·\s*\d+\s*h/)).toBeInTheDocument();
  });

  it('sans showDate (défaut, Calendrier) : pas de ligne jour', () => {
    renderCard();
    expect(screen.queryByText(/·\s*\d+\s*h/)).not.toBeInTheDocument();
  });

  it('avec clubMarker : le nom du club devient une chip (span), une seule occurrence', () => {
    renderCard({ clubMarker: { name: 'Padel Arena', accent: '#34b27b' } });
    const els = screen.getAllByText('Padel Arena');
    expect(els).toHaveLength(1);
    expect(els[0].tagName).toBe('SPAN'); // pastille Chip, plus le <div> sous-titre texte
  });

  it('sans clubMarker : nom du club en texte simple, pas une chip (non-régression)', () => {
    renderCard();
    const el = screen.getByText('Padel Arena');
    expect(el.tagName).toBe('SPAN');
    expect(el).not.toHaveStyle('padding: 5px 10px'); // le padding est la signature du Chip
  });

  it('bandeau teinté à l’accentColor du club de la réservation', () => {
    const { container } = renderCard({
      reservation: mkRes({
        resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Padel Arena', slug: 'demo', timezone: 'Europe/Paris', accentColor: '#34b27b' } },
      }),
    });
    const band = container.querySelector('[data-agenda-band]');
    expect(band?.getAttribute('style')).toContain('#34b27b');
  });

  it('sans accentColor sur le club : le bandeau replie sur l’accent du thème (bleu Palova par défaut en test)', () => {
    const { container } = renderCard();
    const band = container.querySelector('[data-agenda-band]');
    expect(band?.getAttribute('style')).toContain(ACCENTS.blue);
  });
});

// Depuis que l'agenda couvre les créneaux où l'on n'est QUE joueur (partie rejointe, invitation
// sur la résa privée d'un ami), la carte a deux visages. Toutes les mutations montées par
// ReservationPlayersInline/OpenMatchToggle sont gardées `reservation.userId` côté serveur :
// les afficher à un invité ne lui offrirait que des 403.
describe('ReservationAgendaCard — joueur invité (non titulaire)', () => {
  const guest = (over: Record<string, unknown> = {}) => mkRes({ viewerIsOrganizer: false, ...over });

  it('propose « Quitter » et jamais « Annuler »', () => {
    const onLeave = jest.fn();
    renderCard({ reservation: guest(), onLeave });

    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    const quit = screen.getByRole('button', { name: 'Quitter' });
    expect(quit).toBeEnabled();
    fireEvent.click(quit);
    expect(onLeave).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('n offre aucune édition des joueurs (roster en lecture seule)', () => {
    renderCard({ reservation: guest() });
    expect(screen.queryByRole('button', { name: /Ajouter un joueur/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Partie ouverte aux membres' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réservation privée' })).not.toBeInTheDocument();
  });

  it('affiche SA part, pas le total du créneau', () => {
    renderCard({ reservation: guest({ myShare: 6.25 }) });
    expect(screen.getByText('6,25€')).toBeInTheDocument();
    expect(screen.queryByText('25€')).not.toBeInTheDocument();
  });

  it('le titulaire garde le total même quand sa part est connue', () => {
    renderCard({ reservation: mkRes({ myShare: 6.25 }) });
    expect(screen.getByText('25€')).toBeInTheDocument();
  });

  it('invité : la part est précédée du libellé « Votre part »', () => {
    renderCard({ reservation: guest({ myShare: 6.25 }) });
    expect(screen.getByText('Votre part')).toBeInTheDocument();
    expect(screen.getByText('6,25€')).toBeInTheDocument();
  });

  it('titulaire : pas de libellé « Votre part » (le prix est celui du créneau, sans ambiguïté)', () => {
    renderCard();
    expect(screen.queryByText('Votre part')).not.toBeInTheDocument();
  });

  it('désactive « Quitter » sur une partie déjà commencée', () => {
    renderCard({ reservation: guest({ startTime: past, endTime: pastEnd }), past: true, onLeave: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Quitter' })).not.toBeInTheDocument();
  });

  // Le roster en lecture seule était une impasse : côté titulaire un coéquipier mène à sa
  // fiche (ReservationPlayersInline passe `profileLinks`), côté invité les mêmes noms étaient
  // morts — rien pour retrouver le niveau de son partenaire ni lui écrire.
  const withGuestViewer = () => guest({ participants: [
    { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Paul', lastName: 'Guérin', avatarUrl: null },
    { id: 'p2', userId: 'u-me', isOrganizer: false, firstName: 'Camille', lastName: 'Durand', avatarUrl: null },
  ] });

  it('le tap d’un coéquipier ouvre ses options (fiche, message)', () => {
    renderCard({ reservation: withGuestViewer(), viewerUserId: 'u-me' });
    fireEvent.click(screen.getByRole('button', { name: /Actions pour Paul Guérin/ }));
    expect(screen.getByRole('link', { name: 'Voir son profil' })).toHaveAttribute('href', '/joueurs/u-org');
    expect(screen.getByRole('button', { name: 'Envoyer un message' })).toBeInTheDocument();
  });

  it('sa propre place n’est pas un lien et porte la pastille « vous »', () => {
    renderCard({ reservation: withGuestViewer(), viewerUserId: 'u-me' });
    expect(screen.queryByRole('link', { name: /Camille Durand/ })).not.toBeInTheDocument();
    expect(screen.getByText('vous')).toBeInTheDocument();
  });

  // Filet de sécurité : un payload sans le champ (vieux client, fixture) ne doit jamais
  // ouvrir « Annuler » sur la réservation de quelqu'un d'autre.
  it('un champ viewerIsOrganizer absent dégrade vers « invité »', () => {
    const sansChamp = mkRes();
    delete (sansChamp as Partial<MyReservation>).viewerIsOrganizer;
    renderCard({ reservation: sansChamp, onLeave: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitter' })).toBeInTheDocument();
  });
});
