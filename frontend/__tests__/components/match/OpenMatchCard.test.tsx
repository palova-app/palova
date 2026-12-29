import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OpenMatchCard, OpenMatchCardProps } from '../../../components/match/OpenMatchCard';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { OpenMatch } from '../../../lib/api';

jest.mock('next/navigation', () => ({
  usePathname: () => '/parties',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  notificationsStreamUrl: () => 'http://x/stream',
  api: {
    searchClubMembers: jest.fn().mockResolvedValue([]),
    getMyProfile: jest.fn().mockResolvedValue({ firstName: 'Test', lastName: 'User', email: 't@t.fr', avatarUrl: null }),
    setOpenMatchTeams: jest.fn().mockResolvedValue({ id: 'r1' }),
    // AddPlayerSheet embarque FriendsQuickRow, qui appelle listClubFriends dès le montage.
    listClubFriends: jest.fn().mockResolvedValue([]),
  },
}));

const future = new Date(Date.now() + 48 * 3600e3).toISOString();

function makeMatch(over: Partial<OpenMatch> = {}): OpenMatch {
  return {
    id: 'm1',
    resourceName: 'Terrain 1',
    startTime: future,
    endTime: future,
    maxPlayers: 4,
    pricePerPlayer: '6.25',
    spotsLeft: 2,
    full: false,
    viewerIsParticipant: false,
    viewerIsOrganizer: false,
    players: [{ userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 as (1 | 2) }],
    lastMessageAt: null,
    unreadCount: 0,
    messageCount: 0,
    ...over,
  };
}

function makeProps(match: OpenMatch, overProps: Partial<OpenMatchCardProps> = {}): OpenMatchCardProps {
  return {
    match,
    timezone: 'Europe/Paris',
    slug: 'demo',
    token: 'tok',
    busy: false,
    addingOpen: false,
    onJoin: jest.fn(),
    onLeave: jest.fn(),
    onRemovePlayer: jest.fn(),
    onSetTeams: jest.fn(),
    onSwitchSide: jest.fn(),
    onAddPlayer: jest.fn(),
    onReplacePlayer: jest.fn(),
    onToggleAdd: jest.fn(),
    onCancelAdd: jest.fn(),
    onRecordResult: jest.fn(),
    canRecordResult: false,
    levelSystemEnabled: true,
    onOpenChat: jest.fn(),
    onAuthPrompt: jest.fn(),
    ...overProps,
  };
}

describe('OpenMatchCard', () => {
  it('affiche le badge Amicale quand competitive=false', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ competitive: false }))} /></ThemeProvider>);
    expect(screen.getByText('Amicale')).toBeInTheDocument();
  });

  it('affiche le badge Classée par défaut (competitive=true ou absent)', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ competitive: true }))} /></ThemeProvider>);
    expect(screen.getByText('Classée')).toBeInTheDocument();
  });

  it('système de niveau désactivé : aucun badge Classée/Amicale ni fourchette de niveau', () => {
    const { unmount } = render(
      <ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ targetLevelMin: 4, targetLevelMax: 6 }), { levelSystemEnabled: false })} /></ThemeProvider>
    );
    expect(screen.queryByText('Classée')).not.toBeInTheDocument();
    expect(screen.queryByText(/Niveau/)).not.toBeInTheDocument();
    unmount();
    render(
      <ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ competitive: false }), { levelSystemEnabled: false })} /></ThemeProvider>
    );
    expect(screen.queryByText('Amicale')).not.toBeInTheDocument();
  });

  it('système de niveau désactivé : le genre reste affiché (axe indépendant du niveau)', () => {
    render(
      <ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ gender: 'WOMEN' }), { levelSystemEnabled: false })} /></ThemeProvider>
    );
    expect(screen.getByText('Féminine')).toBeInTheDocument();
  });

  it('affiche le badge Féminine quand gender=WOMEN', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ gender: 'WOMEN' }))} /></ThemeProvider>);
    expect(screen.getByText('Féminine')).toBeInTheDocument();
  });

  it('affiche le badge Mixte quand gender=MIXED', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ gender: 'MIXED' }))} /></ThemeProvider>);
    expect(screen.getByText('Mixte')).toBeInTheDocument();
  });

  it('aucun badge de genre si gender null', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ gender: null }))} /></ThemeProvider>);
    expect(screen.queryByText('Féminine')).not.toBeInTheDocument();
    expect(screen.queryByText('Mixte')).not.toBeInTheDocument();
  });

  it('« Discuter » est actif pour un utilisateur connecté et appelle onOpenChat', () => {
    const match = makeMatch({ viewerIsParticipant: false });
    const onOpenChat = jest.fn();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { onOpenChat })} />
      </ThemeProvider>
    );
    expect(screen.getByText('VS')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: /discuter/i });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onOpenChat).toHaveBeenCalledWith(match);
  });

  it('en-tête : même vignette « billet » que Mon agenda — horaire + jour/durée dans le bandeau', () => {
    const match = makeMatch({ startTime: '2030-01-15T10:00:00.000Z', endTime: '2030-01-15T11:30:00.000Z' });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    // Paris (UTC+1 en janvier) : mêmes helpers fmtHour/fmtDate que ReservationAgendaCard/AgendaEntryCard.
    expect(screen.getByText('11h00–12h30')).toBeInTheDocument();
    expect(screen.getByText('mar. 15 janv. · 1 h 30')).toBeInTheDocument();
    expect(screen.getByText('Terrain 1')).toBeInTheDocument();
  });

  it('affiche le club (clubLabel) sur la même ligne que le titre, comme dans Mon agenda', () => {
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(makeMatch(), { clubName: 'Padel Arena Paris' })} />
      </ThemeProvider>
    );
    expect(screen.getByText('Padel Arena Paris')).toBeInTheDocument();
  });

  it('affiche le chip sport quand showSport et sport sont fournis', () => {
    const match = makeMatch({ sport: { key: 'padel', name: 'Padel' } });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { showSport: true })} />
      </ThemeProvider>
    );
    expect(screen.getByText('Padel')).toBeInTheDocument();
  });

  it('masque le chip sport quand showSport est false', () => {
    const match = makeMatch({ sport: { key: 'padel', name: 'Padel' } });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { showSport: false })} />
      </ThemeProvider>
    );
    expect(screen.queryByText('Padel')).not.toBeInTheDocument();
  });

  it('affiche le badge numérique (nombre de messages) quand unreadCount > 0', () => {
    const match = makeMatch({ unreadCount: 3, messageCount: 5, viewerIsParticipant: true });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    expect(screen.getByLabelText('3 non lus')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('affiche un badge neutre avec le total de messages quand il n\'y a pas de non lus', () => {
    const match = makeMatch({ unreadCount: 0, messageCount: 5 });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    expect(screen.getByLabelText('5 messages')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('n\'affiche pas de badge quand il n\'y a aucun message', () => {
    const match = makeMatch({ unreadCount: 0, messageCount: 0 });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    expect(screen.queryByLabelText(/non lus/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/messages?/)).not.toBeInTheDocument();
  });

  it('anonyme : « Rejoindre » appelle onAuthPrompt, et « Discuter » ouvre aussi l\'invite', () => {
    const match = makeMatch();
    const onAuthPrompt = jest.fn(), onJoin = jest.fn(), onOpenChat = jest.fn();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { isAnonymous: true, onAuthPrompt, onJoin, onOpenChat })} />
      </ThemeProvider>
    );
    fireEvent.click(screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0]);
    expect(onAuthPrompt).toHaveBeenCalledWith(match);
    expect(onJoin).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Discuter/i }));
    expect(onAuthPrompt).toHaveBeenCalledTimes(2);
    expect(onOpenChat).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Ça m'intéresse/i })).not.toBeInTheDocument();
  });

  it('non-participant : tap sur une place libre rejoint à cette place précise', () => {
    const match = makeMatch();
    const onJoin = jest.fn();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { onJoin })} />
      </ThemeProvider>
    );
    // org occupe (éq.1, G) → la 1re cellule libre rendue est (éq.1, D).
    fireEvent.click(screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0]);
    expect(onJoin).toHaveBeenCalledWith(match, { team: 1, slot: 1 });
  });

  it("le bouton « Rejoindre » de la barre d'actions n'existe plus", () => {
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(makeMatch())} />
      </ThemeProvider>
    );
    // Nom exact : ne matche pas les cellules « Rejoindre l'équipe N ».
    expect(screen.queryByRole('button', { name: 'Rejoindre' })).not.toBeInTheDocument();
  });

  it('partie passée ou complète : aucune cellule « Rejoindre »', () => {
    const past = new Date(Date.now() - 3600e3).toISOString();
    const { unmount } = render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(makeMatch({ startTime: past, endTime: past }))} />
      </ThemeProvider>
    );
    expect(screen.queryByRole('button', { name: /Rejoindre/ })).not.toBeInTheDocument();
    unmount();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(makeMatch({ full: true, spotsLeft: 0 }))} />
      </ThemeProvider>
    );
    expect(screen.queryByRole('button', { name: /Rejoindre/ })).not.toBeInTheDocument();
  });

  it('participant : cellules libres inertes + bouton « Quitter »', () => {
    const match = makeMatch({ viewerIsParticipant: true });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    expect(screen.queryByRole('button', { name: /Rejoindre/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quitter/ })).toBeInTheDocument();
    expect(screen.getAllByText('Place libre').length).toBeGreaterThan(0);
  });

  it('organisateur : feuille d\'actions → « Passer dans l\'équipe 2 » appelle onSetTeams', () => {
    const match = makeMatch({
      viewerIsOrganizer: true, viewerIsParticipant: true, spotsLeft: 0, full: true,
      players: [
        { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 as (1 | 2) },
        { userId: 'u-bob', firstName: 'Bob', lastName: 'B', avatarUrl: null, isOrganizer: false, team: 1 as (1 | 2) },
        { userId: 'u-cara', firstName: 'Cara', lastName: 'C', avatarUrl: null, isOrganizer: false, team: 2 as (1 | 2) },
        { userId: 'u-dan', firstName: 'Dan', lastName: 'D', avatarUrl: null, isOrganizer: false, team: 2 as (1 | 2) },
      ],
    });
    const onSetTeams = jest.fn();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { onSetTeams })} />
      </ThemeProvider>
    );
    // Tap sur Bob → feuille d'actions → « Passer dans l'équipe 2 » (pleine → échange avec Dan).
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Bob B' }));
    fireEvent.click(screen.getByRole('button', { name: /Passer dans l'équipe 2/ }));
    // Échange Bob ↔ Dan sur la place D (slot 1) ; Org et Cara gardent la place G (slot 0).
    expect(onSetTeams).toHaveBeenCalledWith(match, {
      'u-org': 1, 'u-bob': 2, 'u-cara': 2, 'u-dan': 1,
    }, {
      'u-org': 0, 'u-bob': 1, 'u-cara': 0, 'u-dan': 1,
    });
  });

  it('affiche un bouton Partager (même en anonyme)', () => {
    const match = makeMatch();
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match, { isAnonymous: true })} />
      </ThemeProvider>
    );
    expect(screen.getByRole('button', { name: /partager/i })).toBeInTheDocument();
  });

  it("l'URL partagée est versionnée par l'état (?s=cardVersion) et le texte enrichi", async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    (navigator as { share?: unknown }).share = share;
    const match = makeMatch({ cardVersion: 'abc123def456' });
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(match)} />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /partager/i }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({
      url: expect.stringContaining('/parties/m1?s=abc123def456'),
      text: expect.stringContaining('place'),
    })));
    delete (navigator as { share?: unknown }).share;
  });

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — le payload le porte
  // encore — pour verrouiller qu'il n'affleure plus nulle part à l'écran.
  it('mini-terrain : affiche « Prénom Nom » même si le payload porte un pseudo', () => {
    const match = makeMatch({
      players: [{ userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 as (1 | 2), pseudo: 'SmashMaster' }],
    });
    render(<ThemeProvider><OpenMatchCard {...makeProps(match)} /></ThemeProvider>);
    expect(screen.getByText('Org A')).toBeInTheDocument();
    expect(screen.queryByText('SmashMaster')).not.toBeInTheDocument();
  });

  it('feuille « Remplacer » : l’en-tête nomme le joueur remplacé, pseudo ignoré', () => {
    const match = makeMatch({
      viewerIsOrganizer: true, viewerIsParticipant: true, spotsLeft: 0, full: true,
      players: [
        { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 as (1 | 2) },
        { userId: 'u-bob', firstName: 'Bob', lastName: 'B', avatarUrl: null, isOrganizer: false, team: 1 as (1 | 2), pseudo: 'SmashMaster' },
        { userId: 'u-cara', firstName: 'Cara', lastName: 'C', avatarUrl: null, isOrganizer: false, team: 2 as (1 | 2) },
        { userId: 'u-dan', firstName: 'Dan', lastName: 'D', avatarUrl: null, isOrganizer: false, team: 2 as (1 | 2) },
      ],
    });
    // addingOpen doit être vrai dès le départ : dans ce test isolé, rien ne relève le
    // prop en réponse à onToggleAdd (c'est le parent — OpenMatches — qui fait ça en vrai).
    render(<ThemeProvider><OpenMatchCard {...makeProps(match, { addingOpen: true })} /></ThemeProvider>);
    expect(screen.queryByRole('button', { name: 'Actions pour SmashMaster' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Bob B' }));
    fireEvent.click(screen.getByRole('button', { name: /Remplacer par un autre joueur/ }));
    expect(screen.getByRole('dialog', { name: 'Remplacer Bob B' })).toBeInTheDocument();
  });
});

// « Je suis déjà inscrit » lu d'un coup d'œil : anneau (échelle page), fanion dans le bandeau
// (échelle carte), pastille « vous » sur ma place (échelle terrain). Avant, rien ne le disait
// au-dessus du bouton « Quitter », en bas de carte.
describe('OpenMatchCard — carte signée « vous êtes dans cette partie »', () => {
  const withViewer = (over: Partial<OpenMatch> = {}) => makeMatch({
    players: [
      { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 as (1 | 2) },
      { userId: 'u-moi', firstName: 'Moi', lastName: 'Z', avatarUrl: null, isOrganizer: false, team: 2 as (1 | 2) },
    ],
    ...over,
  });

  it('participant : fanion « Vous jouez » DANS le bandeau + anneau sur la carte', () => {
    const { container } = render(
      <ThemeProvider><OpenMatchCard {...makeProps(withViewer({ viewerIsParticipant: true }))} /></ThemeProvider>
    );
    const band = container.querySelector('[data-agenda-band]');
    expect(band?.textContent).toContain('Vous jouez');
    expect(container.querySelector('[data-billet-ring]')).not.toBeNull();
  });

  it('organisateur : le fanion dit « Vous organisez » (et le bas de carte ne le répète plus)', () => {
    const { container } = render(
      <ThemeProvider><OpenMatchCard {...makeProps(withViewer({ viewerIsParticipant: true, viewerIsOrganizer: true }))} /></ThemeProvider>
    );
    const band = container.querySelector('[data-agenda-band]');
    expect(band?.textContent).toContain('Vous organisez');
    // Une seule occurrence : la pastille jumelle de la barre d'actions a été retirée.
    expect(screen.getAllByText('Vous organisez')).toHaveLength(1);
  });

  it('non-inscrit : ni fanion ni anneau', () => {
    const { container } = render(
      <ThemeProvider><OpenMatchCard {...makeProps(withViewer())} /></ThemeProvider>
    );
    expect(screen.queryByText(/Vous jouez|Vous organisez/)).not.toBeInTheDocument();
    expect(container.querySelector('[data-billet-ring]')).toBeNull();
  });

  it('mini-terrain : la pastille « vous » ne marque QUE ma place', () => {
    render(
      <ThemeProvider>
        <OpenMatchCard {...makeProps(withViewer({ viewerIsParticipant: true }), { viewerUserId: 'u-moi' })} />
      </ThemeProvider>
    );
    const tag = screen.getByText('vous');
    expect(tag).toBeInTheDocument();
    // Elle vit dans la cellule de « Moi Z », pas dans celle de l'organisateur.
    const cell = tag.closest('[data-player-slot]');
    expect(cell?.textContent).toContain('Moi Z');
    expect(cell?.textContent).not.toContain('Org A');
  });

  it('mini-terrain : aucune pastille « vous » sans viewerUserId', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(withViewer({ viewerIsParticipant: true }))} /></ThemeProvider>);
    expect(screen.queryByText('vous')).not.toBeInTheDocument();
  });
});

// Une partie déjà jouée reste consultable (lien partagé, notification de chat, saisie du
// résultat) mais elle n'est plus une offre : le lendemain, la fiche promettait encore
// « 2 places », des sièges « + Ajouter » et un bouton « Quitter ».
describe('OpenMatchCard — partie terminée', () => {
  const passe = new Date(Date.now() - 26 * 3600e3).toISOString();
  const ended = (over: Partial<OpenMatch> = {}) => makeMatch({ startTime: passe, endTime: passe, ...over });

  it('annonce « Terminée » au lieu des places restantes', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(ended())} /></ThemeProvider>);
    expect(screen.getByText('Terminée')).toBeInTheDocument();
    expect(screen.queryByText(/places?$/)).not.toBeInTheDocument();
  });

  it('n’offre plus « Quitter » à un participant', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(ended({ viewerIsParticipant: true }))} /></ThemeProvider>);
    expect(screen.queryByRole('button', { name: 'Quitter' })).not.toBeInTheDocument();
  });

  it('n’offre plus à l’organisateur d’ajouter un joueur', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(ended({ viewerIsOrganizer: true }))} /></ThemeProvider>);
    expect(screen.queryByRole('button', { name: /Ajouter un joueur/ })).not.toBeInTheDocument();
  });

  it('garde « Discuter » — c’est là que mène la notification de message', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(ended())} /></ThemeProvider>);
    expect(screen.getByRole('button', { name: 'Discuter' })).toBeInTheDocument();
  });

  // Non-régression : une partie à venir garde son offre.
  it('à venir : les places et « Quitter » restent', () => {
    render(<ThemeProvider><OpenMatchCard {...makeProps(makeMatch({ viewerIsParticipant: true }))} /></ThemeProvider>);
    expect(screen.getByText('2 places')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitter' })).toBeInTheDocument();
  });
});
