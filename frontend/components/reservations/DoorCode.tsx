'use client';
import { useEffect, useState } from 'react';
import { api, DoorAccess } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';

/** La serrure met quelques secondes à donner le code : on redemande, puis on laisse l'email faire. */
const POLL_MS = 5_000;
const MAX_POLLS = 8;

/**
 * Code de la porte d'une réservation. Ne rend RIEN tant que le serveur n'en a pas servi : c'est
 * lui seul qui décide qui le voit (joueurs de la réservation), jamais ce composant.
 * `initial` absent = l'écran n'a pas encore l'information, on la demande au montage.
 */
export function DoorCode({ reservationId, token, timezone, initial, style }: {
  reservationId: string;
  token: string;
  timezone?: string;
  initial?: DoorAccess | null;
  style?: React.CSSProperties;
}) {
  const { th } = useTheme();
  const [fetched, setFetched] = useState<DoorAccess | null>(null);
  const [polls, setPolls] = useState(0);
  // Une donnée fraîche du parent (réservation déplacée, par exemple) l'emporte sur l'ancienne.
  const access = initial && initial.status !== 'PREPARING' ? initial : fetched ?? initial ?? null;
  const waiting = polls < MAX_POLLS && (initial === undefined && polls === 0 || access?.status === 'PREPARING');

  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    const h = setTimeout(() => {
      api.getReservationAccess(reservationId, token)
        .then((r) => { if (alive) setFetched(r.access); })
        .catch(() => { /* le code reste dans l'email et dans Mon agenda */ })
        .finally(() => { if (alive) setPolls((n) => n + 1); });
    }, polls === 0 && initial === undefined ? 0 : POLL_MS);
    return () => { alive = false; clearTimeout(h); };
  }, [waiting, polls, reservationId, token, initial]);

  if (!access) return null;
  const hour = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: timezone })
    .format(new Date(iso)).replace(':', 'h');

  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 12, border: `1px solid ${th.line}`, background: th.surface2, ...style }}>
      <Icon name="lock" size={18} color={th.textMute} />
      <div style={{ fontFamily: th.fontUI, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: th.textMute }}>Code de la porte</div>
        {access.status === 'READY' && access.code ? (
          <>
            <div style={{ fontFamily: th.fontMono, fontSize: 26, fontWeight: 700, letterSpacing: 4, color: th.text }}>{access.code}</div>
            {access.from && access.to && (
              <div style={{ fontSize: 13, color: th.textMute }}>Ouvre de {hour(access.from)} à {hour(access.to)}</div>
            )}
          </>
        ) : (
          <div style={{ fontSize: 14, color: th.text }}>
            {access.status === 'PREPARING'
              ? 'Il arrive dans quelques secondes. Vous le retrouverez dans « Mon agenda », onglet « À venir », et par email.'
              : 'Pas encore disponible. Contactez le club avant de venir.'}
          </div>
        )}
      </div>
    </div>
  );
}
