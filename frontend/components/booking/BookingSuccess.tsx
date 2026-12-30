'use client';
import { useEffect, useState } from 'react';
import { api, MyReservation, PlayingSide, TimeSlot } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { durationLabel } from '@/lib/booking/duration';
import { Btn } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { ReservationPlayersInline } from '@/components/reservations/ReservationPlayersInline';
import { OpenMatchSettings } from '@/components/reservations/OpenMatchSettings';
import { PushNudge } from '@/components/notifications/PushNudge';
import { PlayingSidePicker } from '@/components/ui/PlayingSidePicker';
import { eurosTrim } from '@/lib/caisse/payments';
import { useClub } from '@/lib/club/ClubProvider';
import { DoorCode } from '@/components/reservations/DoorCode';

/**
 * Écran de succès de la modale de réservation : la confirmation devient le moment
 * d'organisation de la partie — joueurs/équipes/partie ouverte via les briques
 * post-confirmation existantes (ReservationPlayersInline + OpenMatchSettings), sans timer.
 */
export function BookingSuccess({ reservationId, token, summary, restantEuros, slot, timezone, resourceName, duration, showPartners, askSide, onDone }: {
  reservationId: string;
  token: string;
  /** Résumé du paiement (« Payé avec votre carnet · … », « À régler au club »…). */
  summary: string;
  /** Ce qui reste dû au club après ce règlement, en euros — absent ou 0 : rien à annoncer.
   *  ⚠️ Le titulaire reste responsable du terrain ENTIER : ne rien dire le laisserait croire
   *  qu'il a soldé sa réservation en réglant sa part. */
  restantEuros?: number;
  slot: TimeSlot;
  timezone?: string;
  resourceName?: string;
  duration: number;
  /** Terrain multi-joueurs sur un hôte club → bloc d'organisation. */
  showPartners: boolean;
  /** Padel à 4 et côté de jeu jamais déclaré → on le demande ici (jamais dans le tunnel). */
  askSide?: boolean;
  onDone: () => void;
}) {
  const { th } = useTheme();
  const { club } = useClub();
  // Horloge posée au montage : l'écran n'existe que côté client, après confirmation.
  const [now] = useState(() => Date.now());
  const [resa, setResa] = useState<MyReservation | null>(null);
  const [failed, setFailed] = useState(false);

  // ReservationPlayersInline consomme un MyReservation complet : on le prend dans
  // « Mes réservations » (même source que le calendrier). Échec → lien de repli,
  // jamais d'écran d'erreur après une confirmation réussie.
  const reload = () => {
    api.getMyReservations(token)
      .then((rows) => {
        const r = rows.find((x) => x.id === reservationId) ?? null;
        if (r) { setResa(r); setFailed(false); } else setFailed(true);
      })
      .catch(() => setFailed(true));
  };
  useEffect(() => { if (showPartners) reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Côté de jeu ─────────────────────────────────────────────────────────────
  // Il se choisit ICI, la réservation confirmée — jamais dans le tunnel de paiement (décision
  // d'Emil, 2026-08-16) : c'est le moment où l'on organise la partie, et le mini-terrain plus
  // bas montre le déplacement. Rendu dans la liste des réglages (sous « Type de partie », via
  // `sidePicker`), là où le regard descend déjà. Rien n'est bloquant, il n'y a plus rien à perdre.
  const [side, setSide] = useState<PlayingSide | null>(null);
  /** ⚠️ DEUX gestes, et le second est indispensable : la place a été posée au HOLD, donc AVANT
   *  que la question soit posée — sans lui, le côté déclaré ne vaudrait que pour les parties
   *  SUIVANTES. Best-effort de bout en bout : une préférence ne fait pas rougir un succès. */
  const chooseSide = async (v: PlayingSide) => {
    setSide(v);
    try {
      await api.updateMyProfile({ playingSide: v }, token);
      if (v !== 'BOTH') await api.setMyReservationSlot(reservationId, v === 'LEFT' ? 0 : 1, token);
      reload();
    } catch { /* best-effort */ }
  };

  const hour = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: timezone })
    .format(new Date(iso)).replace(':', 'h');
  const dateLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone })
    .format(new Date(slot.startTime));

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: `${th.success}22`, color: th.successInk, borderRadius: 14, padding: '12px 14px' }}>
        <span style={{ width: 26, height: 26, flex: '0 0 auto', borderRadius: '50%', background: th.success, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={15} color="#fff" stroke={2.6} />
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 15.5, fontWeight: 700 }}>Réservation confirmée !</span>
      </div>

      <div style={{ marginTop: 14 }}>
        <div style={{ fontFamily: th.fontDisplay, fontSize: 16, fontWeight: 700, color: th.text, textTransform: 'capitalize', letterSpacing: -0.3 }}>{dateLabel}</div>
        <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 500, color: th.textMute }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Icon name="clock" size={13} color={th.textFaint} />
            {hour(slot.startTime)} → {hour(slot.endTime)}
          </span>
          <span style={{ whiteSpace: 'nowrap' }}>· {durationLabel(duration)}</span>
          {resourceName ? <span style={{ whiteSpace: 'nowrap' }}>· {resourceName}</span> : null}
        </div>
        <div style={{ marginTop: 7, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text }}>{summary}</div>
        {!!restantEuros && restantEuros > 0 && (
          <div style={{ marginTop: 6, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
            il reste <b style={{ color: th.text }}>{eurosTrim(restantEuros.toFixed(2))}€</b> à régler au club — vous en êtes responsable.
          </div>
        )}
      </div>

      {club?.accessControl && (
        <DoorCode reservationId={reservationId} token={token} timezone={timezone} style={{ marginTop: 16 }} />
      )}

      {showPartners && (
        <div style={{ marginTop: 18 }}>
          {!failed && resa && (
            <OpenMatchSettings reservation={resa} token={token} header onChanged={reload}
              sidePicker={askSide ? (
                <PlayingSidePicker value={side} onChange={chooseSide}
                  hint="Sert à vous placer sur le terrain. Vous pourrez changer de côté à tout moment." />
              ) : null} />
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
            <Icon name="users" size={13} color={th.textMute} />
            <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute }}>Organisez votre partie</span>
          </div>
          {failed ? (
            <a href="/me/reservations" style={{ fontFamily: th.fontUI, fontSize: 13, color: th.accentInk, fontWeight: 600 }}>Gérer ma réservation →</a>
          ) : resa ? (
            <ReservationPlayersInline reservation={resa} token={token} now={now} onChanged={reload} hideOpenMatchSettings />
          ) : (
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>Chargement…</div>
          )}
        </div>
      )}

      {/* ⚠️ SOUS le bloc des réglages, et JAMAIS dans `OpenMatchSettings` : ce composant a pour
          invariant d'afficher la même chose ici et sur la carte d'agenda, et une invitation au
          push n'est pas un réglage de la partie. */}
      <PushNudge reason="Rappel avant la partie, et quand quelqu’un rejoint." style={{ marginTop: 18 }} />

      <div style={{ marginTop: 20 }}>
        <Btn full onClick={onDone}>Terminé</Btn>
      </div>
    </div>
  );
}
