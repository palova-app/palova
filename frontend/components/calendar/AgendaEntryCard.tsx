'use client';

import { useRouter } from 'next/navigation';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm } from '@/lib/chat/messages';
import { ACCENTS } from '@/lib/theme/theme';
import { Chip } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { AgendaEntrySource, agendaKindMeta, agendaItemClub, agendaItemAccent, clubMarker, STATUS_LABEL, REG_LABEL, GENDER_LABEL } from '@/lib/agenda/calendar';
import { MyReservation } from '@/lib/api';
import { isCancellationOpen, isReservationOwner, canLeaveReservation, displayedPriceLabel } from '@/lib/booking/reservations';
import { clubHref } from '@/lib/session/postAuth';
import { KIND_LABEL } from '@/lib/events/events';
import { durationLabel } from '@/lib/booking/duration';
import { sportHasTeams } from '@/lib/level/level';
import { PlayerPills } from '@/components/player/PlayerPills';
import { ReservationPlayersInline } from '@/components/reservations/ReservationPlayersInline';
import { MatchTeams } from '@/components/match/MatchTeams';
import { ReservationAgendaCard } from '@/components/reservations/ReservationAgendaCard';
import { AgendaBillet } from '@/components/calendar/AgendaBillet';

function fmtHour(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}
function fmtDate(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
}

const MATCH_STATUS_LABEL: Record<string, string> = { PENDING: 'À confirmer', CONFIRMED: 'Résultat enregistré', DISPUTED: 'En litige' };

/**
 * Une carte d'agenda « billet » (spec 2026-07-25) : réservation, tournoi, event ou cours,
 * bandeau teinté à l'accent du club de l'entrée. `localSlug` = club courant (sous-domaine),
 * ou null sur la plateforme. Une entrée d'un AUTRE club (« étrangère ») devient une carte-lien
 * qui renvoie vers l'app de ce club, sans actions inline.
 *
 * Remplaçant unique de l'ex-`MyAgendaListItem` : `DayPanel` délègue désormais ici aussi
 * (via `showDay={false}`, le jour étant déjà le titre du panneau) au lieu de dupliquer son
 * propre rendu par kind.
 */
export function AgendaEntryCard({
  item, now, localSlug, token, onCancel, onLeave, onPlayersChanged, onOpenChat, onRecordResult, canRecord,
  existingMatchStatus, showSport, showDay = true, markPast, viewerUserId,
}: {
  item: AgendaEntrySource;
  now: number;
  localSlug: string | null;
  token: string | null;
  onCancel: (r: MyReservation) => void;
  /** Départ volontaire d'un joueur invité (jamais proposé au titulaire, qui annule). */
  onLeave?: (r: MyReservation) => void;
  onPlayersChanged: () => void;
  onOpenChat: (r: MyReservation) => void;
  onRecordResult?: (r: MyReservation) => void;
  canRecord?: (r: MyReservation) => boolean;
  existingMatchStatus?: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED';
  /** Vue cross-club couvrant plusieurs sports → préfixe le sport aux chips. */
  showSport?: boolean;
  /** Faux dans le panneau du jour (DayPanel) : le jour est déjà le titre du panneau. */
  showDay?: boolean;
  /** Liste où passé et à venir se côtoient (le jour COURANT) → une entrée passée porte une
   *  pastille « Terminé ». Ailleurs, l'onglet ou le jour affiché le disent déjà. */
  markPast?: boolean;
  /** Identité du lecteur : marque SA place (« vous ») et évite de le renvoyer vers sa fiche. */
  viewerUserId?: string;
}) {
  const { th } = useTheme();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const pastMark = !!markPast && item.past;
  // Cf. ReservationAgendaCard : profil + message, sinon le tap saute droit sur la fiche.
  const messagePlayer = (userId: string) => openDm(userId, { isDesktop, navigate: (h) => router.push(h) });
  const sportName = !showSport ? null
    : item.kind === 'reservation' ? item.r.resource.sport?.name ?? null
    : item.kind === 'tournament' ? item.reg.tournament.sport?.name ?? null
    : item.kind === 'event' ? item.ev.event.sport?.name ?? null
    : item.enrollment.lesson.sport?.name ?? null;
  const sportPrefix = sportName ? `${sportName} · ` : '';
  const itemSlug = agendaItemClub(item).slug;
  // Les cours restent hors « étranger » (leur lien /cours/{id} est same-origin).
  const isForeign = item.kind !== 'lesson' && localSlug != null && itemSlug !== localSlug;
  const marker = clubMarker(agendaItemClub(item), localSlug);
  const accent = item.kind === 'reservation' ? agendaItemAccent(item, th.accent) : agendaKindMeta(item.kind, th.mode).color;
  const clubChip = marker ? <Chip color={marker.accent}>{marker.name}</Chip> : null;
  const tz = item.kind === 'reservation' ? item.r.resource.club.timezone
    : item.kind === 'tournament' ? item.reg.tournament.club.timezone
    : item.kind === 'lesson' ? item.enrollment.lesson.club.timezone
    : item.ev.event.club.timezone;

  const foreignHref = item.kind === 'reservation' ? clubHref(itemSlug, '/me/reservations')
    : item.kind === 'tournament' ? clubHref(itemSlug, `/tournois/${item.reg.tournament.id}`)
    : item.kind === 'lesson' ? `/cours/${item.enrollment.lesson.id}`
    : clubHref(itemSlug, `/events/${item.ev.event.id}`);

  const linkStyle = { textDecoration: 'none', borderRadius: 9, padding: '6px 12px', background: th.ink, color: th.mode === 'floodlit' ? th.text : '#f7f5ee', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap' } as const;
  const goHint = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
      Voir<Icon name="chevR" size={14} color={th.textMute} />
    </span>
  );

  if (item.kind === 'reservation') {
    const r = item.r;
    // ⚠️ `sportHasTeams`, jamais `=== 'padel'` : tout sport qui oppose deux camps a droit à la
    // même carte — chip de places, mini-terrain, et le pied d'actions. « Discuter » et
    // « Partager » restent gardés par `visibility === 'PUBLIC'` à l'intérieur de la carte, donc
    // n'apparaissent que là où une partie ouverte est possible : rien à gater en double ici.
    const teamed = sportHasTeams(r.resource.sport?.key);
    if (!isForeign && teamed) {
      return (
        <ReservationAgendaCard
          reservation={r} past={item.past} pastMark={pastMark} showSport={showSport} showDate={showDay} token={token} now={now}
          onCancel={onCancel} onLeave={onLeave} onPlayersChanged={onPlayersChanged} onOpenChat={onOpenChat}
          onRecordResult={onRecordResult} canRecord={canRecord} existingMatchStatus={existingMatchStatus}
          clubMarker={marker} viewerUserId={viewerUserId}
        />
      );
    }
    const owner = isReservationOwner(r);
    const canCancel = owner && isCancellationOpen(r, now);
    const canLeave = canLeaveReservation(r, now);
    const showRecord = item.past && !isForeign && !!canRecord?.(r) && !existingMatchStatus;
    const durationMin = Math.round((new Date(r.endTime).getTime() - new Date(r.startTime).getTime()) / 60000);
    const actionsRow = !isForeign && !item.past ? (
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 9 }}>
        {owner ? (
          <button onClick={() => onCancel(r)} disabled={!canCancel}
            style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: canCancel ? 'pointer' : 'not-allowed', borderRadius: 9, padding: '5px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: canCancel ? ACCENTS.coral : th.textFaint }}>
            Annuler
          </button>
        ) : (
          <button onClick={() => onLeave?.(r)} disabled={!canLeave || !onLeave}
            style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: canLeave && onLeave ? 'pointer' : 'not-allowed', borderRadius: 9, padding: '5px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: canLeave && onLeave ? ACCENTS.coral : th.textFaint }}>
            Quitter
          </button>
        )}
      </div>
    ) : null;
    const recordRow = !isForeign && showRecord && onRecordResult ? (
      <div style={{ marginTop: 8 }}>
        <button onClick={() => onRecordResult(r)} style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: 'pointer', borderRadius: 9, padding: '5px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text }}>Saisir le résultat</button>
      </div>
    ) : null;
    const matchStatusRow = !isForeign && item.past && existingMatchStatus && MATCH_STATUS_LABEL[existingMatchStatus] ? (
      <div style={{ marginTop: 8, fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>{MATCH_STATUS_LABEL[existingMatchStatus]}</div>
    ) : null;
    const playersBlock = !isForeign && !item.past && token && owner ? (
      <ReservationPlayersInline reservation={r} token={token} now={now} onChanged={onPlayersChanged} />
    ) : (r.participants?.length ?? 0) > 0 ? (
      <div style={{ display: "flex", alignItems: "center" }}>
        {teamed ? (
          <MatchTeams
            players={(r.participants ?? []).map((p) => ({
              userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
              avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, level: p.level,
              team: (p.team ?? 1) as 1 | 2, slot: p.slot,
            }))}
            capacity={r.capacity ?? 4}
            size="sm"
            // Un coéquipier ouvre sa feuille (profil, message) — sauf sur une entrée d'un AUTRE
            // club, où la carte est elle-même une ancre (`AgendaBillet href`) : ni ancre ni
            // bouton ne peuvent y être imbriqués.
            profileLinks={!isForeign}
            onMessagePlayer={!isForeign && token ? messagePlayer : undefined}
            viewerUserId={viewerUserId}
          />
        ) : (
          <PlayerPills
            players={r.participants ?? []}
            spotsLeft={Math.max(0, (r.capacity ?? 0) - (r.participants?.length ?? 0))}
            size="sm"
            profileLinks={!isForeign}
            viewerUserId={viewerUserId}
          />
        )}
      </div>
    ) : null;

    return (
      <AgendaBillet
        accent={accent}
        kindIcon="calendar"
        kindLabel="Réservation"
        timeLabel={`${fmtHour(r.startTime, tz)}–${fmtHour(r.endTime, tz)}`}
        dayLabel={showDay ? `${fmtDate(r.startTime, tz)} · ${durationLabel(durationMin)}` : undefined}
        past={item.past}
        pastMark={pastMark}
        href={isForeign ? foreignHref : undefined}
        status={<Chip tone={r.status === 'CONFIRMED' ? 'accent' : 'line'}>{STATUS_LABEL[r.status]}</Chip>}
        title={r.resource.name}
        clubLabel={clubChip ?? r.resource.club.name}
        chips={
          <>
            {showSport && r.resource.sport && <Chip tone="line">{r.resource.sport.name}</Chip>}
            {!owner && <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>Votre part</span>}
            <span style={{ fontFamily: th.fontMono, fontWeight: 700, color: th.text }}>{displayedPriceLabel(r)}</span>
            {isForeign && goHint}
          </>
        }
      >
        {playersBlock}
        {actionsRow}
        {recordRow}
        {matchStatusRow}
      </AgendaBillet>
    );
  }

  if (item.kind === 'tournament') {
    const t = item.reg.tournament;
    const dayRangeLabel = `${fmtDate(t.startTime, tz)}${t.endTime ? ` → ${fmtDate(t.endTime, tz)}` : ''}`;
    const captain = item.reg.captain;
    const partner = item.reg.partner;
    return (
      <AgendaBillet
        accent={accent}
        kindIcon="trophy" startTime={t.startTime} endTime={t.endTime} timezone={tz}
        kindLabel="Tournoi"
        timeLabel={fmtHour(t.startTime, tz)}
        dayLabel={dayRangeLabel}
        past={item.past}
        pastMark={pastMark}
        href={isForeign ? foreignHref : undefined}
        status={<Chip color={agendaKindMeta('tournament', th.mode).color}>{REG_LABEL[item.reg.status] ?? item.reg.status}</Chip>}
        title={t.name}
        clubLabel={clubChip ?? t.club.name}
        chips={<Chip tone="line">{sportPrefix}{t.category} · {GENDER_LABEL[t.gender] ?? t.gender}</Chip>}
      >
        {isForeign ? (
          <div>{goHint}</div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <a href={clubHref(t.club.slug, `/tournois/${t.id}`)} style={linkStyle}>Gérer</a>
            {captain && partner && (
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                Équipe : {captain.firstName} {captain.lastName} & {partner.firstName} {partner.lastName}
              </span>
            )}
          </div>
        )}
      </AgendaBillet>
    );
  }

  if (item.kind === 'lesson') {
    const lesson = item.enrollment.lesson;
    const res = lesson.reservation;
    return (
      <AgendaBillet
        accent={accent}
        kindIcon="racket" startTime={res.startTime} endTime={res.endTime} timezone={tz}
        kindLabel="Cours"
        timeLabel={`${fmtHour(res.startTime, tz)}–${fmtHour(res.endTime, tz)}`}
        dayLabel={showDay ? fmtDate(res.startTime, tz) : undefined}
        past={item.past}
        pastMark={pastMark}
        status={<Chip color={agendaKindMeta('lesson', th.mode).color}>{item.enrollment.status === 'CONFIRMED' ? 'Inscrit' : item.enrollment.status}</Chip>}
        title={`Cours · ${lesson.coach.name} · ${res.resource.name}`}
        clubLabel={clubChip ?? lesson.club.name}
        chips={sportName ? <Chip tone="line">{sportName}</Chip> : null}
      >
        <div style={{ display: "flex", alignItems: "center" }}><a href={`/cours/${lesson.id}`} style={linkStyle}>Voir</a></div>
      </AgendaBillet>
    );
  }

  // item.kind === 'event'
  const ev = item.ev.event;
  const dayRangeLabel = `${fmtDate(ev.startTime, tz)}${ev.endTime ? ` → ${fmtDate(ev.endTime, tz)}` : ''}`;
  return (
    <AgendaBillet
      accent={accent}
      kindIcon="bolt" startTime={ev.startTime} endTime={ev.endTime} timezone={tz}
      kindLabel="Event"
      timeLabel={fmtHour(ev.startTime, tz)}
      dayLabel={dayRangeLabel}
      past={item.past}
      pastMark={pastMark}
      href={isForeign ? foreignHref : undefined}
      status={<Chip color={agendaKindMeta('event', th.mode).color}>{REG_LABEL[item.ev.status] ?? item.ev.status}</Chip>}
      title={ev.name}
      clubLabel={clubChip ?? ev.club.name}
      chips={<Chip tone="line">{sportPrefix}{KIND_LABEL[ev.kind]}</Chip>}
    >
      {isForeign ? (
        <div>{goHint}</div>
      ) : (
        <div style={{ display: "flex", alignItems: "center" }}><a href={clubHref(ev.club.slug, `/events/${ev.id}`)} style={linkStyle}>Voir</a></div>
      )}
    </AgendaBillet>
  );
}
