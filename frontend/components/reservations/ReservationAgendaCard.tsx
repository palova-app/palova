'use client';

import { useRouter } from 'next/navigation';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm } from '@/lib/chat/messages';
import { ACCENTS } from '@/lib/theme/theme';
import { Btn, Chip } from '@/components/ui/atoms';
import { AgendaBillet } from '@/components/calendar/AgendaBillet';
import { MyReservation } from '@/lib/api';
import { ClubMarker, agendaItemAccent } from '@/lib/agenda/calendar';
import { isCancellationOpen, isReservationOwner, canLeaveReservation, displayedPriceLabel } from '@/lib/booking/reservations';
import { rangeLabel } from '@/lib/level/levelMatch';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { durationLabel } from '@/lib/booking/duration';
import { MatchShareButton } from '@/components/match/MatchShareButton';
import { ReservationPlayersInline } from '@/components/reservations/ReservationPlayersInline';
import { MatchTeams } from '@/components/match/MatchTeams';
import { DoorCode } from '@/components/reservations/DoorCode';

const MATCH_STATUS_LABEL: Record<string, string> = { PENDING: 'À confirmer', CONFIRMED: 'Résultat enregistré', DISPUTED: 'En litige' };

function fmtHour(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}
function fmtDate(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
}

export interface ReservationAgendaCardProps {
  reservation: MyReservation;
  past: boolean;
  /** Pastille « Terminé » dans le bandeau (cf. AgendaBillet.pastMark). */
  pastMark?: boolean;
  /** Vue cross-club couvrant plusieurs sports → chip sport en plus du nom du club. */
  showSport?: boolean;
  /** Vue liste (pas de titre de jour au-dessus) → une ligne jour + durée apparaît sous l'horaire. */
  showDate?: boolean;
  token: string | null;
  now: number;
  onCancel: (r: MyReservation) => void;
  /** Départ volontaire d'un joueur invité (jamais proposé au titulaire, qui annule). */
  onLeave?: (r: MyReservation) => void;
  onPlayersChanged: () => void;
  /** Ouvre la feuille de chat de cette réservation — montée une seule fois au niveau de la page. */
  onOpenChat: (r: MyReservation) => void;
  onRecordResult?: (r: MyReservation) => void;
  canRecord?: (r: MyReservation) => boolean;
  existingMatchStatus?: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED';
  /** Marqueur « autre club » : le nom du club devient une chip teintée à son accentColor. */
  clubMarker?: ClubMarker | null;
  /** Identité du lecteur — sans elle, le roster en lecture seule ne peut ni marquer SA place
   *  (« vous ») ni éviter de le renvoyer vers sa propre fiche. */
  viewerUserId?: string;
}

// Carte « billet » d'une réservation padel dans « Mon agenda » (spec 2026-07-25) : bandeau
// horaire teinté à l'accent du CLUB DE L'ENTRÉE (AgendaBillet, y compris pour le club courant —
// une seule règle de couleur), corps = terrain/club/pastilles, joueurs + actions en pied.
//
// Deux rôles depuis que l'agenda couvre aussi les créneaux où l'on n'est QUE joueur (partie
// rejointe, invitation sur la résa privée d'un ami) :
//  — titulaire (`viewerIsOrganizer`) : Annuler + édition des joueurs/équipes + ouvrir/fermer ;
//  — invité : Quitter sa place, sa part au lieu du total, roster en lecture seule.
// Toutes les mutations montées par ReservationPlayersInline/OpenMatchSettings sont gardées
// `reservation.userId` côté serveur : les monter pour un invité n'offrirait que des 403.
export function ReservationAgendaCard({
  reservation: r, past, pastMark, showSport, showDate = false, token, now,
  onCancel, onLeave, onPlayersChanged, onOpenChat, onRecordResult, canRecord, existingMatchStatus, clubMarker,
  viewerUserId,
}: ReservationAgendaCardProps) {
  const { th } = useTheme();
  const levelEnabled = useLevelSystemEnabled();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  // Mêmes options qu'ailleurs au tap d'un coéquipier (profil + message) : sans le message, la
  // cellule n'offrirait qu'un geste et sauterait droit sur la fiche.
  const messagePlayer = (userId: string) => openDm(userId, { isDesktop, navigate: (h) => router.push(h) });

  const capacity = r.capacity ?? 0;
  const participants = r.participants ?? [];
  const spotsLeft = Math.max(0, capacity - participants.length);
  const full = spotsLeft <= 0;
  const isPublic = r.visibility === 'PUBLIC';
  const owner = isReservationOwner(r);
  const canCancel = owner && !past && isCancellationOpen(r, now);
  const canLeave = canLeaveReservation(r, now) && !past;
  // Les bornes survivent en base à la désactivation du classement (leur écriture est gatée sur
  // le sport, pas sur le réglage) : c'est ici qu'on refuse de les afficher.
  const hasLevel = levelEnabled && isPublic && (r.targetLevelMin != null || r.targetLevelMax != null);
  const showRecordBtn = past && !!canRecord?.(r) && !existingMatchStatus && !!onRecordResult;
  const matchStatusLabel = past && !!existingMatchStatus ? MATCH_STATUS_LABEL[existingMatchStatus] : null;
  // ⚠️ Discuter et Partager ont été séparés (ils partageaient `!past`) : le serveur sert le
  // fil d'une partie PASSÉE en écriture — c'est le débrief d'après match que l'email de chat
  // promet — et celui d'une partie archivée en lecture. Le cacher ici laissait ce lien d'email
  // comme seule porte d'entrée. Partager, lui, n'a aucun sens une fois la partie jouée.
  const showChat = isPublic && !!token;
  const showShare = !past && isPublic && !!token;
  const hasFooter = showChat || !past || showRecordBtn || !!matchStatusLabel;

  const tint = (hex: string) => ({
    background: th.mode === 'floodlit' ? `${hex}1f` : `${hex}55`,
    color: th.mode === 'floodlit' ? hex : th.ink,
  });
  const chatTint = tint(ACCENTS.emerald);
  const actionBtn = { height: 38, fontSize: 13.5, padding: '0 14px' } as const;

  const tz = r.resource.club.timezone;
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/parties/${r.id}` : `/parties/${r.id}`;
  const accent = agendaItemAccent({ kind: 'reservation', r }, th.accent);

  const durationMin = Math.round((new Date(r.endTime).getTime() - new Date(r.startTime).getTime()) / 60000);
  const timeLabel = `${fmtHour(r.startTime, tz)}–${fmtHour(r.endTime, tz)}`;
  const dayLabel = showDate ? `${fmtDate(r.startTime, tz)} · ${durationLabel(durationMin)}` : undefined;

  return (
    <AgendaBillet
      accent={accent}
      kindIcon="calendar"
      kindLabel="Réservation"
      timeLabel={timeLabel}
      dayLabel={dayLabel}
      past={past}
      pastMark={pastMark}
      status={!past && <Chip tone={full ? 'mute' : 'accent'}>{full ? 'Complet' : `${spotsLeft} place${spotsLeft > 1 ? 's' : ''}`}</Chip>}
      title={r.resource.name}
      clubLabel={clubMarker ? <Chip color={clubMarker.accent}>{clubMarker.name}</Chip> : r.resource.club.name}
      chips={
        <>
          {showSport && r.resource.sport && <Chip tone="line">{r.resource.sport.name}</Chip>}
          {hasLevel && <Chip tone="line">{rangeLabel(r.targetLevelMin ?? null, r.targetLevelMax ?? null)}</Chip>}
          {/* Un invité voit SA part : afficher les 25 € du créneau lui ferait croire qu'il les doit. */}
          {!owner && <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>Votre part</span>}
          <span style={{ fontFamily: th.fontMono, fontWeight: 700, color: th.text }}>{displayedPriceLabel(r)}</span>
        </>
      }
    >
      {!past && token && r.access && (
        <DoorCode reservationId={r.id} token={token} timezone={tz} initial={r.access} style={{ marginTop: 12 }} />
      )}
      {!past && token && owner ? (
        <ReservationPlayersInline reservation={r} token={token} now={now} onChanged={onPlayersChanged} />
      ) : participants.length > 0 ? (
        <div style={{ marginTop: 10 }}>
          <MatchTeams
            players={participants.map((p) => ({
              userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
              avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, level: p.level,
              team: (p.team ?? 1) as 1 | 2, slot: p.slot,
            }))}
            capacity={capacity}
            size="sm"
            // Même règle que côté titulaire (ReservationPlayersInline) : un coéquipier ouvre sa
            // feuille (profil, message). Sans ça, l'invité et le créneau passé n'offraient que
            // des noms morts.
            profileLinks
            onMessagePlayer={token ? messagePlayer : undefined}
            viewerUserId={viewerUserId}
          />
        </div>
      ) : null}

      {hasFooter && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 12, paddingTop: 12, borderTop: `1px solid ${th.line}` }}>
          {showChat && (
            <Btn variant="surface" style={{ ...actionBtn, ...chatTint }} onClick={() => onOpenChat(r)}>Discuter</Btn>
          )}
          {showShare && (
            <MatchShareButton compact style={actionBtn} title={r.resource.name} url={shareUrl} />
          )}
          {showRecordBtn && (
            <Btn variant="surface" style={actionBtn} onClick={() => onRecordResult!(r)}>Saisir le résultat</Btn>
          )}
          {matchStatusLabel && !showRecordBtn && (
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>{matchStatusLabel}</span>
          )}
          {!past && (
            <span style={{ marginLeft: 'auto' }}>
              {owner ? (
                <button onClick={() => onCancel(r)} disabled={!canCancel}
                  style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: canCancel ? 'pointer' : 'not-allowed', borderRadius: 9, padding: '5px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: canCancel ? ACCENTS.coral : th.textFaint }}>
                  Annuler
                </button>
              ) : (
                // Un invité libère SA place ; il ne peut pas annuler le créneau de l'organisateur.
                <button onClick={() => onLeave?.(r)} disabled={!canLeave || !onLeave}
                  style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: canLeave && onLeave ? 'pointer' : 'not-allowed', borderRadius: 9, padding: '5px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: canLeave && onLeave ? ACCENTS.coral : th.textFaint }}>
                  Quitter
                </button>
              )}
            </span>
          )}
        </div>
      )}
    </AgendaBillet>
  );
}
