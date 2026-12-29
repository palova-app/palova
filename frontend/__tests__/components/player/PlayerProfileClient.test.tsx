import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { PlayerProfileClient } from '@/components/player/PlayerProfileClient';
import { api, PlayerAggregate, PlayerProfile } from '@/lib/api';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

// openDm réel remplacé par un espion (son comportement desktop/mobile est testé dans openDm.test.ts).
const openDm = jest.fn();
jest.mock('@/lib/chat/messages', () => ({ openDm: (...a: unknown[]) => openDm(...a) }));

const HEADER = {
  userId: 'u2', firstName: 'Karim', lastName: 'Bennali', pseudo: null, avatarUrl: null,
  level: { calibrated: true, level: 3.5, tier: 'Confirmé', isProvisional: false, reliability: 80, matchesPlayed: 12 },
  sharedClubs: [{ id: 'club-demo', name: 'Padel Arena Paris', slug: 'padel-arena-paris' }],
  playingSide: null, dominantHand: null, playingSince: null, totalMatches: 0, isMe: false,
};

const STATS: PlayerAggregate = {
  played: 12, wins: 8, losses: 4, winRate: 67,
  setsWon: 18, setsLost: 10, gamesWon: 150, gamesLost: 120,
  currentStreak: 1, bestWinStreak: 3,
  form: ['W', 'L', 'W'],
  partners: [{ userId: 'p1', firstName: 'Inès', lastName: 'Faure', pseudo: null, played: 5, wins: 4 }],
  opponents: [{ userId: 'o1', firstName: 'Hugo', lastName: 'Mercier', pseudo: null, played: 7, wins: 3 }],
  nemesis: null, favouriteOpponent: null, playPattern: null,
};

/** Payload par défaut : profil fermé, rien d'ouvert. Chaque test n'écrase que ce qu'il teste. */
function profile(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    header: HEADER, canViewStats: false, fftRanking: null, statsClosedReason: 'NOBODY', canRequestStats: true,
    matches: [], matchesTotal: 0, hasMoreMatches: false, together: null, levelPoints: [], stats: null,
    ...overrides,
  };
}

const TOGETHER = {
  togetherPlayed: 3, togetherWins: 2, againstPlayed: 0, viewerWinsAgainst: 0, targetWinsAgainst: 0,
  lastTogetherMatch: { playedAt: '2026-07-28T10:00:00Z', sets: [[6, 4], [6, 2]] as [number, number][], viewerTeam: 1 },
};

function renderClient() {
  return render(<ThemeProvider><PlayerProfileClient userId="u2" /></ThemeProvider>);
}

describe('PlayerProfileClient', () => {
  // ⚠️ Le rétablissement des vrais timers appartient au CYCLE, pas au corps du test : un test à
  // faux timers qui échoue ne rejouerait pas son `useRealTimers()` et contaminerait tout le
  // fichier (les promesses des tests suivants ne se résolvent plus).
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('affiche le rang FFT daté quand le serveur le sert', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-08-10T12:00:00Z'));
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS,
      fftRanking: { rank: 4512, league: 'OCCITANIE', tournaments: 6, evolution: '=', month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07' },
    }));
    renderClient();
    expect(await screen.findByText(/4.512e au classement FFT/)).toBeInTheDocument();
    expect(screen.getByText('Classement d’août 2026 · publié le 4 août')).toBeInTheDocument();
  });

  it('aucun rang FFT quand le serveur n’en sert pas', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile());
    renderClient();
    await waitFor(() => expect(screen.getByText('Karim Bennali')).toBeInTheDocument());
    expect(screen.queryByText(/classement FFT/i)).toBeNull();
  });

  it('profil ouvert : affiche le bilan, l’historique et « Vous deux », pas le mur', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS, together: TOGETHER,
      levelPoints: [{ playedAt: '2026-07-01T10:00:00Z', level: 3.2 }, { playedAt: '2026-07-28T10:00:00Z', level: 3.5 }],
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Karim Bennali')).toBeInTheDocument());
    expect(screen.queryByText(/n.a pas ouvert ses statistiques/)).not.toBeInTheDocument();
    expect(screen.getByText('Membre de Padel Arena Paris')).toBeInTheDocument();
    // « Vous deux » ne dépend PAS de canViewStats (spec 2026-08-09 §3.2) : un régresseur qui la
    // gaterait sur !canViewStats passerait inaperçu si aucun test « profil ouvert » ne la vérifiait.
    expect(screen.getByText('Vous deux')).toBeInTheDocument();
    expect(screen.getByText(/3 matchs ensemble/)).toBeInTheDocument();
  });

  // ⚠️ Le raccord qui compte : le bilan affiché doit être celui que le SERVEUR a calculé sur
  // tout l'historique, pas un recalcul depuis `matches` (une page de 10). Ici `matches` est
  // vide et `stats.played` vaut 12 : un recalcul local afficherait 0.
  it('le bilan vient de `stats`, jamais de la page de matchs chargée', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS, matches: [],
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('12')).toBeInTheDocument());
    expect(screen.getByText('8 V')).toBeInTheDocument();
  });

  it('affiche partenaires et adversaires fréquents, chacun avec le bilan du sujet', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS,
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Ses partenaires')).toBeInTheDocument());
    expect(screen.getByText('Ses adversaires')).toBeInTheDocument();
    expect(screen.getByText('5 matchs · 4 V ensemble')).toBeInTheDocument();
    expect(screen.getByText('7 matchs · 3 V contre lui')).toBeInTheDocument();
  });

  // Rivalités : classées par RÉSULTAT, là où les colonnes le sont par fréquence.
  it('affiche les deux bilans extrêmes quand ils sont tranchés', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false,
      stats: {
        ...STATS,
        nemesis: { userId: 'n1', firstName: 'Karim', lastName: 'Haddad', pseudo: null, played: 4, wins: 1 },
        favouriteOpponent: { userId: 'f1', firstName: 'Sofia', lastName: 'Volkova', pseudo: null, played: 5, wins: 4 },
      },
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Son bourreau')).toBeInTheDocument());
    expect(screen.getByText('1 V · 3 D en 4 matchs')).toBeInTheDocument();
    expect(screen.getByText('Sa victime')).toBeInTheDocument();
    expect(screen.getByText('4 V · 1 D en 5 matchs')).toBeInTheDocument();
  });

  // ⚠️ La paire doit rester SYMÉTRIQUE : n'imager qu'un seul des deux côtés laisserait croire
  // que seul le mauvais bilan mérite un nom. Ce test tombe si l'un des deux est reneutralisé
  // sans l'autre (c'est arrivé deux fois le 2026-08-10, dans les deux sens).
  it('nomme les deux bilans dans le même registre', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false,
      stats: {
        ...STATS,
        nemesis: { userId: 'n1', firstName: 'Karim', lastName: 'Haddad', pseudo: null, played: 6, wins: 0 },
        favouriteOpponent: { userId: 'f1', firstName: 'Sofia', lastName: 'Volkova', pseudo: null, played: 5, wins: 5 },
      },
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Son bourreau')).toBeInTheDocument());
    expect(screen.getByText('Sa victime')).toBeInTheDocument();
    // L'ancien registre, lui, ne revient pas.
    expect(screen.queryByText(/bête noire/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/client/i)).not.toBeInTheDocument();
  });

  // ⚠️ Rien de tranché → rien affiché : une « bête noire » à 50 % de victoires serait fausse.
  it('n’affiche aucune rivalité quand le serveur n’en désigne pas', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS,
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Ses partenaires')).toBeInTheDocument());
    expect(screen.queryByText('Son bourreau')).not.toBeInTheDocument();
    expect(screen.queryByText('Sa victime')).not.toBeInTheDocument();
  });

  // Une carte vide au milieu de la page est pire qu'une carte absente : sous 2 points la
  // courbe se tait, sa carte doit disparaître avec elle.
  it('pas de carte « Progression » sous deux points de niveau', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS,
      levelPoints: [{ playedAt: '2026-07-01T10:00:00Z', level: 3.2 }],
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Karim Bennali')).toBeInTheDocument());
    expect(screen.queryByLabelText('Progression')).not.toBeInTheDocument();
  });

  // ⚠️ La recherche est envoyée au SERVEUR : filtrer côté client ne verrait que la page de 10
  // chargée, et un partenaire bien réel resterait introuvable dès son 11ᵉ match.
  it('la recherche part au serveur, après la pause de frappe', async () => {
    jest.useFakeTimers();
    const spy = jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      canViewStats: true, statsClosedReason: null, canRequestStats: false, stats: STATS,
    }));
    renderClient();
    await act(async () => { jest.advanceTimersByTime(400); });

    fireEvent.change(screen.getByLabelText('Chercher un joueur dans les matchs'), { target: { value: 'lea' } });
    // Avant la pause, rien n'est parti avec la recherche.
    expect(spy).not.toHaveBeenCalledWith('u2', 'tok', expect.anything(), 'lea');
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(spy).toHaveBeenCalledWith('u2', 'tok', 10, 'lea');
  });

  it('profil fermé : affiche le mur + le bouton de demande', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile());
    renderClient();
    await waitFor(() => expect(screen.getByText(/n’a pas ouvert ses statistiques/)).toBeInTheDocument());
    expect(screen.getByText('Demander à voir ses stats')).toBeInTheDocument();
  });

  it('cible bloquée : mur neutre, SANS bouton de demande et sans rien dire du réglage', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({ statsClosedReason: 'BLOCKED', canRequestStats: false }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Ces statistiques ne sont pas visibles.')).toBeInTheDocument());
    expect(screen.queryByText('Demander à voir ses stats')).not.toBeInTheDocument();
  });

  // Le motif du refus vient du SERVEUR et doit arriver tel quel à l'écran : c'est ce raccord
  // qui empêche d'accuser une cible qui a bien ouvert ses stats — à ses clubs, dont le lecteur
  // (un gérant non adhérent, par exemple) ne fait simplement pas partie.
  it('stats réservées aux clubs : le mur dit le réglage, pas un refus', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({ statsClosedReason: 'CLUB_MEMBERS_ONLY' }));
    renderClient();
    await waitFor(() => expect(screen.getByText(/réserve ses statistiques aux membres de ses clubs/)).toBeInTheDocument());
    expect(screen.queryByText(/n’a pas ouvert ses statistiques/)).not.toBeInTheDocument();
    expect(screen.getByText('Demander à voir ses stats')).toBeInTheDocument();
  });

  it('clic sur le bouton : appelle requestPlayerStats et affiche « Demande envoyée »', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile());
    const requestSpy = jest.spyOn(api, 'requestPlayerStats').mockResolvedValue({ ok: true });
    renderClient();
    await waitFor(() => screen.getByText('Demander à voir ses stats'));
    fireEvent.click(screen.getByText('Demander à voir ses stats'));
    await waitFor(() => expect(screen.getByText('Demande envoyée.')).toBeInTheDocument());
    expect(requestSpy).toHaveBeenCalledWith('u2', 'tok');
  });

  // Raccord manquant : la fiche portait le niveau et les stats, mais aucun moyen d'écrire
  // au joueur — la messagerie et la fiche ne se parlaient pas.
  it('« Envoyer un message » ouvre la conversation avec ce joueur', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({ canViewStats: true, statsClosedReason: null, canRequestStats: false }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Karim Bennali')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer un message' }));
    expect(openDm).toHaveBeenCalledWith('u2', expect.objectContaining({ isDesktop: expect.any(Boolean) }));
  });

  // Depuis que « Mon profil › Niveau » mène ici, on arrive sur SA PROPRE fiche : proposer de
  // s'écrire à soi-même est un bouton dont le seul effet possible est une erreur serveur
  // (CANNOT_MESSAGE_SELF). La place sert au retour vers le profil.
  it('ma propre fiche : pas de message à soi-même, mais le retour au profil', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      header: { ...HEADER, isMe: true }, canViewStats: true, statsClosedReason: null, canRequestStats: false,
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText('Karim Bennali')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Envoyer un message' })).toBeNull();
    expect(screen.getByRole('link', { name: /Modifier mon profil/ })).toHaveAttribute('href', '/me/profile');
  });

  // Le mur des stats fermées ne doit pas emporter le bouton : on peut écrire à quelqu'un
  // dont on ne voit pas les résultats.
  it('profil fermé : le bouton de message reste disponible', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile());
    renderClient();
    await waitFor(() => expect(screen.getByText(/n’a pas ouvert ses statistiques/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Envoyer un message' })).toBeInTheDocument();
  });

  it('stats fermées : le socle et « Vous deux » restent affichés, le détail est absent', async () => {
    jest.spyOn(api, 'getPlayerProfile').mockResolvedValue(profile({
      header: { ...HEADER, playingSide: 'LEFT', dominantHand: 'RIGHT', playingSince: '2026-05-01T10:00:00Z', totalMatches: 42 },
      together: TOGETHER,
    }));
    renderClient();
    await waitFor(() => expect(screen.getByText(/42 matchs/)).toBeInTheDocument());
    expect(screen.getByText(/3 matchs ensemble/)).toBeInTheDocument();
    expect(screen.getByText(/n’a pas ouvert ses statistiques/)).toBeInTheDocument();
    // Le détail reste fermé : ni bilan, ni partenaires.
    expect(screen.queryByText('Ses partenaires')).not.toBeInTheDocument();
  });
});
