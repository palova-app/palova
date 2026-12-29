'use client';
import Link from 'next/link';
import { ClubReservationsResponse } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { nextReservations } from '@/lib/admin/dashboard';

/**
 * Ce qui arrive tout à l'heure — composant PUR : il reçoit les réservations déjà chargées
 * par la page et l'instant courant. Aucun appel réseau de plus.
 *
 * ⚠️ Pas de « prochain créneau libre » ici : ce serait la capacité créneau par créneau,
 * donc le travail du planning, à une maille que le tableau de bord n'a pas à tenir.
 */
export function DashboardNextUp({ reservations, now, timezone }: {
  reservations: ClubReservationsResponse['reservations'];
  now: Date;
  timezone: string | undefined;
}) {
  const { th } = useTheme();
  const prochaines = nextReservations(reservations, now, 3);

  const heure = (iso: string) => new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit', minute: '2-digit', timeZone: timezone,
  }).format(new Date(iso));

  return (
    <section
      aria-label="Le fil du jour"
      style={{ background: th.surface, borderRadius: 18, padding: '16px 18px', boxShadow: `inset 0 0 0 1px ${th.line}`, marginTop: 16 }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <h2 style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: th.accentInk, margin: 0 }}>
          La suite aujourd&rsquo;hui
        </h2>
        <Link href="/admin/planning" style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.accentInk, textDecoration: 'none' }}>
          Voir le planning
        </Link>
      </div>
      {prochaines.length === 0 ? (
        <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0 }}>
          Plus rien aujourd&rsquo;hui.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {prochaines.map((r) => (
            <li key={r.id} style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontFamily: th.fontMono, fontSize: 14, fontWeight: 700, color: th.text }}>{heure(r.startTime)}</span>
              <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text }}>{r.resource?.name}</span>
              {r.status === 'PENDING' && (
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>en attente</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
