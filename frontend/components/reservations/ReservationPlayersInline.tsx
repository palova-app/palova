'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, MyReservation } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm } from '@/lib/chat/messages';
import { dangerBanner } from '@/lib/theme/theme';
import { isPlayerChangeOpen } from '@/lib/booking/reservations';
import { PartnerSearch } from '@/components/tournament/PartnerSearch';
import { PlayerPills } from '@/components/player/PlayerPills';
import { AddPlayerPill } from '@/components/player/AddPlayerPill';
import { MatchTeams, MatchPlayerData } from '@/components/match/MatchTeams';
import { AddPlayerSheet } from '@/components/match/AddPlayerSheet';
import { playerLabel } from '@/lib/names';
import { sportHasTeams } from '@/lib/level/level';
import { OpenMatchSettings } from './OpenMatchSettings';

const ERR: Record<string, string> = {
  PLAYER_CHANGE_TOO_LATE: 'Trop tard pour modifier les joueurs.',
  RESERVATION_NOT_ACTIVE: "Cette réservation n'est pas modifiable.",
  TOO_MANY_PLAYERS: 'La partie est complète.',
  MEMBER_NOT_FOUND: "Ce joueur n'est pas membre du club.",
  PARTNER_DUPLICATE: 'Ce joueur est déjà dans la partie.',
  CANNOT_REMOVE_ORGANIZER: "L'organisateur ne peut pas être retiré.",
  PARTICIPANT_NOT_FOUND: 'Joueur introuvable.',
  TEAM_SIDE_FULL: 'Cette équipe est déjà complète.',
  TEAM_SLOT_TAKEN: 'Cette place est déjà prise.',
  // La map d'équipes envoyée ne couvrait pas tous les joueurs : la composition a bougé entre
  // l'affichage et le geste. Le lecteur n'a rien à corriger — il réessaie sur la liste à jour.
  TEAM_INVALID: 'La composition a changé entre-temps : réessayez.',
  UNAUTHORIZED: "Seul l'organisateur peut modifier cette réservation.",
  // Parties genrées — ces refus viennent des gardes serveur posées le 2026-08-18 sur l'ajout,
  // le remplacement et la permutation d'équipes. ⚠️ Les libellés parlent d'UN AUTRE joueur (on
  // compose ici le terrain de quelqu'un), jamais du lecteur : « renseignez votre sexe » serait
  // faux à cet endroit.
  SEX_REQUIRED: "Ce joueur n'a pas renseigné son sexe : il ne peut pas rejoindre une partie genrée.",
  GENDER_NOT_FEMALE: 'Cette partie est réservée aux joueuses.',
  GENDER_TEAM_FULL: 'Partie mixte : un homme et une femme par équipe — cette place ne lui est pas ouverte.',
};
const msg = (e: string) => ERR[e] ?? e;

// Édition inline des joueurs d'une réservation. Sport à parties ouvertes (padel, tennis) →
// MatchTeams (mini-terrain, ajout ciblé, remplacer / déplacer). Autres sports → liste plate
// PlayerPills.
//
// ⚠️ Le prédicat est `sportHasTeams`, JAMAIS `=== 'padel'` ni `sportHasOpenMatches` : c'est
// exactement celui avec lequel le serveur DÉRIVE les équipes (`mapOwnPlayers` /
// `listMyReservations`). S'en écarter fait retomber le miroir `matchSlots.ts` sur `team ?? 1`,
// donc les deux joueurs du MÊME côté. « Se joue en opposition » n'est PAS « on peut y chercher
// un partenaire » : le squash, le badminton et le pickleball ont deux camps sans entrer dans
// /parties, et jusqu'au 2026-08-23 ils héritaient de la liste plate par ce raccourci.
export function ReservationPlayersInline({ reservation, token, now, onChanged, hideOpenMatchSettings }: {
  reservation: MyReservation;
  token: string;
  now: number;
  onChanged: () => void;
  /** Masque le contrôle d'ouverture interne — utilisé par l'écran de succès de réservation,
   *  qui monte son propre `OpenMatchSettings` juste au-dessus, avec son titre de section. */
  hideOpenMatchSettings?: boolean;
}) {
  const { th } = useTheme();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  // Cible de la recherche : ajouter à une équipe précise, ou remplacer un joueur.
  const [addMode, setAddMode] = useState<{ kind: 'add'; team: 1 | 2; slot?: number } | { kind: 'replace'; player: MatchPlayerData } | null>(null);
  const [busy, setBusy]     = useState(false);
  const [error, setError]   = useState<string | null>(null);

  const canEdit      = isPlayerChangeOpen(reservation, now);
  const teamed       = sportHasTeams(reservation.resource.sport?.key);
  const participants = reservation.participants ?? [];
  const capacity     = reservation.capacity ?? 0;
  const spotsLeft    = Math.max(0, capacity - participants.length);
  // Deux places par équipe = un côté à choisir. En simple, `MatchTeams` masque déjà le repère
  // G/D (`half = 1`) : la feuille d'ajout ne doit pas le réintroduire dans son titre.
  const doubles      = capacity >= 4;
  // Ce bloc n'est monté QUE pour le titulaire de la réservation (cf. ses 3 appelants :
  // AgendaEntryCard, ReservationAgendaCard, BookingSuccess — tous gardés par `owner`), et le
  // titulaire est le participant marqué organisateur : c'est donc l'identité du viewer, sans
  // requête supplémentaire. Sert à ne PAS lui proposer de s'écrire à lui-même.
  const viewerUserId = participants.find((p) => p.isOrganizer)?.userId;
  const messagePlayer = (userId: string) => openDm(userId, { isDesktop, navigate: (h) => router.push(h) });

  /**
   * ⚠️ `onChanged()` part QUOI QU'IL ARRIVE — succès comme échec. Ces gestes sont des SÉQUENCES
   * de deux appels (ajouter le joueur, puis l'épingler sur sa place) : quand le second échoue, le
   * premier a DÉJÀ écrit en base. Laisser l'écran sur sa liste d'avant empoisonnait alors tout ce
   * qui suivait — la map d'équipes du geste suivant ne couvrait plus tous les participants, donc
   * `TEAM_INVALID` à chaque nouvelle tentative, de plus en plus loin de la vraie cause (constaté
   * en dev le 2026-08-18 : un refus de genre légitime se muait en mur inexplicable).
   * L'erreur, elle, reste affichée : l'état local survit au rafraîchissement du parent.
   */
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); }
    catch (e) { setError(msg((e as Error).message)); }
    finally { onChanged(); setBusy(false); }
  };

  /**
   * Ajout ciblé — UN SEUL appel : la place tapée part AVEC l'ajout.
   *
   * ⚠️ C'était une séquence de deux appels (ajouter, puis épingler via `setReservationTeams`).
   * Elle est morte le 2026-08-19, et pas seulement par élégance : la map d'épinglage devait
   * couvrir TOUS les participants (sinon `TEAM_INVALID` en bloc), donc elle dépendait d'une liste
   * qui pouvait avoir vieilli — un échec quelconque empoisonnait tous les gestes suivants.
   * ⚠️ Et surtout : c'est ce qui permet au serveur de REFUSER la place tapée sur une partie
   * genrée (`GENDER_TEAM_FULL`) au lieu de placer l'arrivant en face sans un mot — décision
   * d'Emil du 2026-08-19. Un refus n'écrit rien : personne n'est ajouté quelque part par défaut.
   */
  const addPlayer = (memberId: string, team?: 1 | 2, slot?: number) => {
    setAddMode(null);
    run(() => api.addReservationPlayer(reservation.id, memberId, token, teamed ? { team, slot } : undefined));
  };
  /** Remplacement : retire l'ancien, ajoute le nouveau SUR SA PLACE.
   *  ⚠️ Si l'ajout est refusé (genre, adhésion…), l'ancien est DÉJÀ parti : on le remet avant de
   *  laisser remonter l'erreur, sinon un refus fait perdre un joueur à la partie. */
  const replacePlayer = (oldPlayer: MatchPlayerData, memberId: string) => {
    setAddMode(null);
    const place = teamed ? { team: oldPlayer.team, slot: oldPlayer.slot ?? undefined } : undefined;
    run(async () => {
      if (oldPlayer.participantId) await api.removeReservationPlayer(reservation.id, oldPlayer.participantId, token);
      try {
        await api.addReservationPlayer(reservation.id, memberId, token, place);
      } catch (e) {
        await api.addReservationPlayer(reservation.id, oldPlayer.userId, token, place).catch(() => {});
        throw e;
      }
    });
  };

  // Membre choisi dans la recherche → ajoute ou remplace selon la cible courante.
  const onPickMember = (memberId: string) => {
    if (!addMode) return;
    if (addMode.kind === 'replace') replacePlayer(addMode.player, memberId);
    else addPlayer(memberId, addMode.team, addMode.slot);
  };

  return (
    <div style={{ marginTop: 9 }}>
      {!hideOpenMatchSettings && (
        <OpenMatchSettings reservation={reservation} token={token} now={now} onChanged={onChanged} />
      )}
      {error && (
        <div style={{ ...dangerBanner(th), marginBottom: 8 }}>{error}</div>
      )}
      {teamed ? (
        <MatchTeams
          players={participants.map((p) => ({
            userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
            avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, participantId: p.id, level: p.level,
            team: (p.team ?? 1) as 1 | 2,
            slot: p.slot,
            playingSide: p.playingSide,
          }))}
          capacity={capacity}
          size="sm"
          busy={busy}
          editable={canEdit}
          profileLinks
          onMessagePlayer={messagePlayer}
          viewerUserId={viewerUserId}
          onSetTeams={(teams, slots) => run(() => api.setReservationTeams(reservation.id, teams, token, slots))}
          // ⚠️ Volontairement PAS gardé par `canEdit` : celui-ci porte le délai de changement de
          // JOUEURS, qui ne s'applique pas au côté — on se replace jusqu'au coup d'envoi.
          onSwitchSide={(slot) => run(() => api.setMyReservationSlot(reservation.id, slot, token))}
          onRemove={canEdit ? (p) => run(() => api.removeReservationPlayer(reservation.id, p.participantId!, token)) : undefined}
          canRemove={(p) => canEdit && !p.isOrganizer}
          onReplace={canEdit ? ((p) => setAddMode({ kind: 'replace', player: p })) : undefined}
          canReplace={(p) => canEdit && !p.isOrganizer}
          onAddToTeam={canEdit ? ((team, slot) => setAddMode({ kind: 'add', team, slot })) : undefined}
          activeTarget={addMode?.kind === 'add' ? { team: addMode.team, slot: addMode.slot } : null}
        />
      ) : (
        <PlayerPills
          players={participants.map((p) => ({
            userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
            avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, participantId: p.id,
            level: p.level,
          }))}
          spotsLeft={spotsLeft}
          size="sm"
          busy={busy}
          profileLinks
          viewerUserId={viewerUserId}
          onRemove={canEdit ? (p) => run(() => api.removeReservationPlayer(reservation.id, p.participantId!, token)) : undefined}
          canRemove={(p) => canEdit && !p.isOrganizer}
          firstSpotSlot={canEdit ? (
            <AddPlayerPill size="sm" disabled={busy}
              ariaLabel={`Ajouter un joueur à ${reservation.resource.name}`}
              onClick={() => setAddMode({ kind: 'add', team: 1 })} />
          ) : undefined}
        />
      )}
      {canEdit && addMode && (teamed ? (
        <AddPlayerSheet
          slug={reservation.resource.club.slug} token={token}
          team={addMode.kind === 'add' ? addMode.team : addMode.player.team}
          slot={doubles && addMode.kind === 'add' ? addMode.slot : undefined}
          replaceName={addMode.kind === 'replace' ? playerLabel(addMode.player) : undefined}
          excludeIds={participants.map((p) => p.userId)}
          busy={busy}
          onPick={(m) => onPickMember(m.id)}
          onClose={() => setAddMode(null)}
        />
      ) : (
        <div style={{ marginTop: 10 }}>
          <PartnerSearch
            autoFocus
            slug={reservation.resource.club.slug} token={token} selected={null}
            excludeIds={participants.map((p) => p.userId)}
            onSelect={(m) => onPickMember(m.id)}
            onClear={() => {}}
            disabled={busy}
          />
          <button type="button" onClick={() => setAddMode(null)}
            style={{ marginTop: 8, border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13 }}>Annuler</button>
        </div>
      ))}
    </div>
  );
}
