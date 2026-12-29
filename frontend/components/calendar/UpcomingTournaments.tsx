'use client';
import { activityTint } from '@/lib/theme/activityTheme';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, NationalTournament } from '@/lib/api';
import { platformUrl } from '@/lib/access/clubUrl';
import { clubHref } from '@/lib/session/postAuth';
import { AgendaCard } from '@/components/agenda/AgendaCard';
import { AgendaRail } from '@/components/agenda/AgendaRail';
import { tournamentPlacesLabel } from '@/lib/club/clubhouse';
import { setSpansMultipleSports } from '@/lib/booking/sportBadge';
import { fillRatio, formatDateTimeRange } from '@/lib/tournament/tournament';

const GENDER_LABEL: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };
const MAX = 4;

// Aperçu des prochains tournois nationaux sur la vitrine visiteur. Vide → rien rendu.
// `items` (optionnel) = tournois préchargés par le parent (évite un double fetch) ;
// `hideTitle` laisse le parent poser son propre en-tête de section.
export function UpcomingTournaments({ items: preloaded, hideTitle }: { items?: NationalTournament[] | null; hideTitle?: boolean } = {}) {
  const { th } = useTheme();
  const [fetched, setFetched] = useState<NationalTournament[] | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const selfFetch = preloaded === undefined;

  useEffect(() => {
    if (!selfFetch) return;
    api.listNationalTournaments().then(setFetched).catch(() => setFetched([]));
  }, [selfFetch]);
  useEffect(() => { const t = setTimeout(() => setNow(new Date()), 0); return () => clearTimeout(t); }, []);

  const items = selfFetch ? fetched : preloaded;
  if (!items || items.length === 0) return null; // déjà trié par date côté backend

  const top = items.slice(0, MAX);
  const showSport = setSpansMultipleSports(top.map((t) => t.sport?.key));
  return (
    <>
      {!hideTitle && (
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute, padding: '30px 20px 0' }}>
          📅 Prochains tournois
        </div>
      )}
      <div style={{ padding: '12px 20px 0' }}>
        <AgendaRail prevLabel="Tournois précédents" nextLabel="Tournois suivants">
          {top.map((t) => (
            <AgendaCard
              startTime={t.startTime} endTime={t.endTime} timezone={t.club.timezone}
              key={t.id}
              icon="trophy"
              accent={activityTint('tournament', th.mode, th.text)}
              tag={`${t.category} · ${GENDER_LABEL[t.gender]}`}
              title={t.name}
              subtitle={[t.club.name, t.club.city].filter(Boolean).join(' · ')}
              dateLabel={formatDateTimeRange(t.startTime, t.endTime, t.club.timezone)}
              deadline={t.registrationDeadline}
              now={now}
              ratio={fillRatio(t)}
              places={tournamentPlacesLabel(t)}
              price={t.entryFee ? `${t.entryFee} €` : null}
              sportLabel={showSport ? (t.sport?.name ?? null) : null}
              onClick={() => { window.location.href = clubHref(t.club.slug, `/tournois/${t.id}`); }}
            />
          ))}
        </AgendaRail>
        <a href={platformUrl('/#tournois')} style={{ display: 'inline-block', marginTop: 10, fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, color: th.text, textDecoration: 'none' }}>
          Voir tout le calendrier →
        </a>
      </div>
    </>
  );
}
