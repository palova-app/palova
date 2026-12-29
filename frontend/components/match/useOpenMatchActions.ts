'use client';
import { useState, useEffect } from 'react';
import { api, ClubDetail, OpenMatch, JoinTarget } from '@/lib/api';
import { MatchPlayerData } from '@/components/match/MatchTeams';
import type { PlayerPillData } from '@/components/player/PlayerPills';
import { inRange } from '@/lib/level/levelMatch';
import { JOIN_ERRORS } from '@/lib/match/matchJoinErrors';
export { JOIN_ERRORS };

// État d'attente de confirmation avant de rejoindre OU d'ouvrir le chat.
// `kind` distingue l'action à rejouer une fois confirmée — cf. `confirmPending`.
type Pending =
  | { kind: 'join'; match: OpenMatch; target?: JoinTarget; levelWarning: boolean; newClub: boolean }
  | { kind: 'chat'; match: OpenMatch };

// Logique d'actions d'une partie ouverte (rejoindre/quitter/équipes/chat/intérêt/résultat)
// + cibles de modales. `reload` recharge la source (liste complète OU partie unique).
// `isMember` : le viewer est-il déjà membre ACTIF de CE club ? (false → rejoindre/ouvrir le
// chat passent par une confirmation, cf. spec 2026-07-27-confirmation-adhesion-club).
export function useOpenMatchActions({ club, token, myLevel, isMember, reload }: {
  club: ClubDetail; token: string | null; myLevel: number | null; isMember: boolean; reload: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [recordingFor, setRecordingFor] = useState<OpenMatch | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Partie dont l'étape Stripe (« Payer maintenant ») est ouverte — le join est DÉJÀ acquis
  // (place tenue 15 min), cette étape ne fait que régler la part. Pendant de `paying` côté rails
  // (useRailJoin) — même mécanique, `club` n'a juste pas besoin d'être porté ici (mono-club).
  const [paying, setPaying] = useState<OpenMatch | null>(null);
  const [chatting, setChatting] = useState<OpenMatch | null>(null);
  const [authPrompt, setAuthPrompt] = useState<OpenMatch | null>(null);
  // Toast d'action « Vous avez rejoint / quitté la partie » (posé UNIQUEMENT au join et au leave,
  // pas au retrait d'un autre joueur), auto-effacé après 4 s. Rendu par OpenMatchModals (partagé
  // liste + page détail) ; la liste l'utilise aussi pour faire défiler+pulser la carte déplacée.
  const [flash, setFlash] = useState<{ match: OpenMatch; kind: 'joined' | 'left' } | null>(null);
  // Partie rejointe ET réglée : ouvre « Vous êtes dans la partie » (`JoinSuccessSheet`). Posé à
  // la fin du geste, jamais au join d'une place qui attend encore sa carte.
  const [joinedDone, setJoinedDone] = useState<OpenMatch | null>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  // Renvoie `true` si `fn` a réussi — `payPending` s'en sert pour ne monter l'étape Stripe
  // qu'après une place réellement acquise (jamais sur une place prise entre-temps).
  const act = async (m: OpenMatch, fn: () => Promise<unknown>, onDone?: () => void): Promise<boolean> => {
    if (!token) return false;
    setBusyId(m.id); setError('');
    try { await fn(); await reload(); onDone?.(); return true; }
    catch (e) {
      const code = (e as Error).message;
      setError(JOIN_ERRORS[code] ?? code);
      // ⚠️ Recharger MÊME en échec (2026-08-19) : ces gestes sont parfois des séquences, et un
      // écran resté sur un état que le serveur n'a plus empoisonne tout ce qui suit. Le
      // rechargement était réservé à `TEAM_SLOT_TAKEN` ; il vaut pour n'importe quel refus.
      await reload().catch(() => {});
      return false;
    }
    finally { setBusyId(null); }
  };

  /**
   * Ajout ciblé — UN SEUL appel : la place tapée part AVEC l'ajout (miroir exact de
   * `ReservationPlayersInline`, cf. le commentaire long qui y vit).
   * ⚠️ C'est ce qui permet au serveur de REFUSER la place sur une partie genrée plutôt que de
   * placer l'arrivant en face sans un mot (décision d'Emil, 2026-08-19) — et ça supprime la
   * séquence à deux appels dont l'échec laissait l'écran périmé.
   */
  const addPlayerToTeam = (m: OpenMatch, memberId: string, team?: 1 | 2, slot?: number) => {
    setAddingId(null);
    act(m, () => api.addOpenMatchPlayer(club.slug, m.id, memberId, token!, { team, slot }));
  };

  /** ⚠️ L'ancien est retiré AVANT que le remplaçant soit accepté : si l'ajout est refusé, on le
   *  remet, sinon un refus fait perdre un joueur à la partie. */
  const replacePlayer = (m: OpenMatch, oldPlayer: MatchPlayerData, memberId: string) => {
    setAddingId(null);
    const place = { team: oldPlayer.team, slot: oldPlayer.slot ?? undefined };
    act(m, async () => {
      await api.removeOpenMatchPlayer(club.slug, m.id, oldPlayer.userId, token!);
      try {
        await api.addOpenMatchPlayer(club.slug, m.id, memberId, token!, place);
      } catch (e) {
        await api.addOpenMatchPlayer(club.slug, m.id, oldPlayer.userId, token!, place).catch(() => {});
        throw e;
      }
    });
  };

  // Marquer le fil lu et éteindre la pastille 💬 sont désormais à la charge du CORPS du fil
  // (MatchChatThread, monté par OpenMatchChatSheet une fois `chatting` posé) — point de passage
  // unique de la boîte de réception (api.markInboxRead), plus une route dédiée à ce club.
  const doOpenChat = (m: OpenMatch) => { setChatting(m); };
  const openChat = (m: OpenMatch) => {
    if (!isMember) { setPending({ kind: 'chat', match: m }); return; }
    doOpenChat(m);
  };

  const doJoin = (
    m: OpenMatch,
    target?: JoinTarget,
    settlement: { settle: 'CLUB' | 'ONLINE' } | { settle: 'PACKAGE'; packageId: string } = { settle: 'CLUB' },
  ) =>
    act(m, () => api.joinOpenMatch(club.slug, m.id, token!, target, settlement), () => setFlash({ match: m, kind: 'joined' }));

  const join = (m: OpenMatch, target?: JoinTarget) => {
    // ⚠️ Confirmation INCONDITIONNELLE (2026-08-08), même motif que useRailJoin : c'est le
    // montant qui la justifie, pas les avertissements.
    const levelWarning = !inRange(myLevel, m.targetLevelMin ?? null, m.targetLevelMax ?? null);
    const newClub = !isMember;
    setPending({ kind: 'join', match: m, target, levelWarning, newClub });
  };
  /** « Régler au club » (ou « Ouvrir » pour le chat) : chemin historique, sans échéance.
   *  ⚠️ Pour un join, la feuille reste ouverte pendant l'appel et ne se ferme qu'au SUCCÈS —
   *  sur échec l'erreur s'affiche là où le geste a eu lieu (cf. `useRailJoin.confirmPending`). */
  const confirmPending = async () => {
    if (!pending) return;
    if (pending.kind !== 'join') { setPending(null); doOpenChat(pending.match); return; }
    const ok = await doJoin(pending.match, pending.target, { settle: 'CLUB' });
    if (ok) { setPending(null); setJoinedDone(pending.match); }
  };
  /**
   * « Payer maintenant » : on rejoint D'ABORD (la place est tenue 15 min), puis on ouvre
   * l'étape Stripe — même raisonnement que `useRailJoin.payPending`. N'ouvre l'étape que si le
   * join a RÉUSSI (place prise entre-temps → pas de formulaire pour une place jamais obtenue).
   */
  const payPending = async () => {
    if (!pending || pending.kind !== 'join') return;
    const { match, target } = pending;
    // ⚠️ `dueCents` est lu APRÈS le join : c'est le serveur qui applique l'abonnement du joueur
    // au moment où la place est prise. Sans ce garde, un abonné traversait un formulaire de
    // carte pour une place que le serveur venait de solder. `undefined` (serveur antérieur) ⇒
    // comportement d'avant.
    let dueCents: number | undefined;
    const ok = await act(
      match,
      async () => { dueCents = (await api.joinOpenMatch(club.slug, match.id, token!, target, { settle: 'ONLINE' })).dueCents; },
      () => setFlash({ match, kind: 'joined' }),
    );
    // ⚠️ `pending` n'est retiré qu'ICI : la feuille de participation reste montée du choix au
    // formulaire de carte (une seule page) — cf. `useRailJoin.payPending`.
    if (!ok) return;
    setPending(null);
    if (dueCents !== 0) setPaying(match);
    else setJoinedDone(match);
  };
  /** Régler sa part sur-le-champ avec un carnet ou un porte-monnaie — consommation immédiate,
   *  aucune tenue de place ni étape Stripe (pendant de `confirmPending`/`payPending`). */
  const payWithPackage = async (packageId: string) => {
    if (!pending || pending.kind !== 'join') return;
    const ok = await doJoin(pending.match, pending.target, { settle: 'PACKAGE', packageId });
    if (ok) { setPending(null); setJoinedDone(pending.match); }
  };
  const leave = (m: OpenMatch) => act(m, () => api.leaveOpenMatch(club.slug, m.id, token!), () => setFlash({ match: m, kind: 'left' }));
  const removePlayer = (m: OpenMatch, p: PlayerPillData) => act(m, () => api.removeOpenMatchPlayer(club.slug, m.id, p.userId, token!));
  const setTeams = (m: OpenMatch, teams: Record<string, 1 | 2>, slots?: Record<string, number>) =>
    act(m, () => api.setOpenMatchTeams(club.slug, m.id, teams, token!, slots));
  /** « Je change de côté » : ouvert à tout PARTICIPANT (organisateur compris), contrairement à
   *  `setTeams` qui réarrange tout le monde et reste à l'organisateur. Le serveur recompose les
   *  maps et échange avec le partenaire — on ne lui envoie que la place visée. */
  const switchSide = (m: OpenMatch, slot: number) =>
    act(m, () => api.setMyReservationSlot(m.id, slot, token!));
  const onToggleAdd = (m: OpenMatch) => setAddingId((prev) => (prev === m.id ? null : m.id));
  const onCancelAdd = () => setAddingId(null);

  return {
    busyId, error, addingId, recordingFor, pending, paying, chatting, authPrompt, flash, joinedDone,
    setError, setAddingId, setRecordingFor, setChatting, setAuthPrompt, setFlash,
    join, confirmPending, payPending, payWithPackage, cancelPending: () => setPending(null),
    dismissPaying: () => setPaying(null),
    /** Carte acceptée : la place est réglée, on passe à « Vous êtes dans la partie ». */
    paidOnline: () => { setJoinedDone(paying); setPaying(null); },
    closeJoinedDone: () => setJoinedDone(null),
    leave, removePlayer, setTeams, switchSide, addPlayerToTeam, replacePlayer,
    openChat, onToggleAdd, onCancelAdd,
  };
}

export type OpenMatchActions = ReturnType<typeof useOpenMatchActions>;
