'use client';
import { activityTint } from '@/lib/theme/activityTheme';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { tournamentPlacesLabel } from '@/lib/club/clubhouse';
import { AgendaItem, eventPlacesLabel, KIND_LABEL } from '@/lib/events/events';
import { fillRatio, formatDateTimeRange } from '@/lib/tournament/tournament';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { AgendaCard } from '@/components/agenda/AgendaCard';
import { AgendaRail } from '@/components/agenda/AgendaRail';

const GENDER_LABEL: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };

// « Prochains events » : tournois + animations fusionnés (nom de fichier historique conservé).
// Depuis la spec 2026-07-24 : de VRAIES AgendaCard restylées dans le rail partagé AgendaRail
// (une carte à la fois + points en mobile, étagère + flèches en desktop) — plus de
// mini-tuiles dédiées. `now` null avant le mount (hydration-safe).
export function TournamentsAlaUne({ items, timezone, now = null, multiSport = false }: { items: AgendaItem[]; timezone: string; now?: Date | null; multiSport?: boolean }) {
  const { th } = useTheme();
  const router = useRouter();
  const shown = items.filter((item) => item.source !== 'lesson');
  if (items.length === 0) return null;
  const count = `${shown.length} résultat${shown.length > 1 ? 's' : ''}`;
  return (
    // padding 20 = le débordement d'`AgendaRail` (margin -20) : à 16 le scroller dépassait de
    // 4px hors du cadre arrondi et les cartes s'y montraient au défilement.
    <div style={{ ...cardStyle(th), padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
        <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 9, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: th.mode === 'floodlit' ? `${activityTint('tournament', th.mode, th.text)}26` : `${activityTint('tournament', th.mode, th.text)}40` }}>
          <Icon name="trophy" size={15} color={th.mode === 'floodlit' ? activityTint('tournament', th.mode, th.text) : th.ink} />
        </span>
        <span style={{ fontFamily: th.fontUI, fontWeight: 800, fontSize: 14, color: th.text }}>Prochains events</span>
        <span style={{ marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>{count}</span>
        {/* « Tout voir » : même lien que « Ça joue bientôt », vers la page complète. */}
        <Link href="/events" style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.accentInk, textDecoration: 'none', whiteSpace: 'nowrap' }}>Tout voir</Link>
      </div>
      {/* fadeFrom = la surface de CETTE carte : le fondu par défaut part du fond de page (beige)
          et bavait en bande grise le long du bord blanc dès que le rail était défilé. */}
      <AgendaRail prevLabel="Activités précédentes" nextLabel="Activités suivantes" fadeFrom={th.surface}>
        {shown.map((item) => {
          const isT = item.source === 'tournament';
          const id = isT ? item.tournament.id : item.event.id;
          const priceValue = isT
            ? (item.tournament.entryFee ? `${item.tournament.entryFee} €` : null)
            : (item.event.price != null && Number(item.event.price) > 0 ? `${Number(item.event.price)} €` : null);
          return (
            <AgendaCard
              startTime={item.startTime} endTime={item.endTime} timezone={timezone}
              key={`${item.source}-${id}`}
              icon={isT ? 'trophy' : 'bolt'}
              accent={isT ? activityTint('tournament', th.mode, th.text) : activityTint('event', th.mode, th.text)}
              tag={isT ? `${item.tournament.category} · ${GENDER_LABEL[item.tournament.gender]}` : KIND_LABEL[item.event.kind]}
              title={isT ? item.tournament.name : item.event.name}
              dateLabel={formatDateTimeRange(item.startTime, item.endTime, timezone)}
              deadline={isT ? item.tournament.registrationDeadline : item.event.registrationDeadline}
              now={now}
              ratio={isT ? fillRatio(item.tournament) : fillRatio({ confirmedCount: item.event.confirmedCount, maxTeams: item.event.capacity })}
              places={isT ? tournamentPlacesLabel(item.tournament) : eventPlacesLabel(item.event)}
              price={priceValue}
              extra={!isT && item.event.memberOnly ? 'Membres' : null}
              sportLabel={multiSport ? ((isT ? item.tournament.sport?.name : item.event.sport?.name) ?? null) : null}
              onClick={() => router.push(isT ? `/tournois/${id}` : `/events/${id}`)}
            />
          );
        })}
      </AgendaRail>
    </div>
  );
}
