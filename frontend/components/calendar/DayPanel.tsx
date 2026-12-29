'use client';

import { useTheme } from '@/lib/theme/ThemeProvider';
import { CalendarEntry, agendaKey } from '@/lib/agenda/calendar';
import { MyReservation } from '@/lib/api';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { AgendaEntryCard } from '@/components/calendar/AgendaEntryCard';

/** Titre du panneau à partir de la clé jour (déjà exprimée dans le bon fuseau). */
function dayTitle(dayKey: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${dayKey}T00:00:00Z`));
}

// Panneau du jour du Calendrier « Mon agenda » — délègue entièrement le rendu de chaque
// entrée à AgendaEntryCard (spec 2026-07-25) avec showDay={false} : le jour est déjà le
// titre du panneau, pas besoin de le répéter dans le bandeau de chaque carte. Les 4 formes
// dupliquées ici avant cette date ont disparu.
export function DayPanel({
  dayKey, entries, localSlug, token, now, onCancel, onLeave, onPlayersChanged, onOpenChat, onReserve, reserveLabel,
  onRecordResult, canRecord, showSport, matchStatusFor, viewerUserId,
}: {
  dayKey: string;
  entries: CalendarEntry[];
  localSlug: string | null;
  token: string | null;
  now: number;
  onCancel: (r: MyReservation) => void;
  /** Départ volontaire d'un joueur invité (jamais proposé au titulaire, qui annule). */
  onLeave?: (r: MyReservation) => void;
  onPlayersChanged: () => void;
  onOpenChat: (r: MyReservation) => void;
  onReserve: () => void;
  reserveLabel: string;
  onRecordResult?: (r: MyReservation) => void;
  canRecord?: (r: MyReservation) => boolean;
  showSport?: boolean; // vue cross-club couvrant plusieurs sports → préfixe le sport au sous-titre
  matchStatusFor?: (reservationId: string) => 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED' | undefined;
  /** Identité du lecteur, transmise aux cartes (fiche d'un coéquipier, pastille « vous »). */
  viewerUserId?: string;
}) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop(700);

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6, color: th.textMute }}>
        {dayTitle(dayKey)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 12, alignItems: 'start', marginTop: 10 }}>
        {entries.length === 0 ? (
          <div style={{ gridColumn: '1 / -1', padding: '18px 0', textAlign: 'center', fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>
            Rien ce jour-là.
            <div style={{ marginTop: 10 }}>
              <button onClick={onReserve}
                style={{ border: 'none', cursor: 'pointer', borderRadius: 12, padding: '10px 16px', background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}>
                {reserveLabel}
              </button>
            </div>
          </div>
        ) : (
          entries.map((e) => (
            <AgendaEntryCard
              key={agendaKey(e)}
              item={e}
              showDay={false}
              // Le calendrier est la seule liste qui mélange passé et à venir : une entrée déjà
              // jouée y porte une pastille « Terminé ». L'opacité seule ne se lit pas, et le titre
              // du panneau ne donne qu'une date — pas « c'est fini ». Les onglets « À venir » et
              // « Passées », eux, le disent déjà par leur nom : ils ne l'arment pas.
              markPast
              localSlug={localSlug}
              token={token}
              now={now}
              onCancel={onCancel}
              onLeave={onLeave}
              onPlayersChanged={onPlayersChanged}
              onOpenChat={onOpenChat}
              onRecordResult={onRecordResult}
              canRecord={canRecord}
              showSport={showSport}
              viewerUserId={viewerUserId}
              existingMatchStatus={e.kind === 'reservation' ? matchStatusFor?.(e.r.id) : undefined}
            />
          ))
        )}
      </div>
    </div>
  );
}
