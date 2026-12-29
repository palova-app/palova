'use client';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, Tournament, ClubEvent, TournamentGender, ClubEventKind, LessonSummary } from '@/lib/api';
import {
  mergeAgenda, applyAgendaFilters, agendaFacets, agendaCounts, emptyFilterState,
  eventsFilterCount, EventFilterState,
} from '@/lib/events/events';
import {
  loadEventsFilterPref, saveEventsFilterPref, loadEventsFiltersOpenPref, saveEventsFiltersOpenPref,
} from '@/lib/events/eventsFilterPrefs';
import { clubIsMultiSport } from '@/lib/booking/sportBadge';
import { ActivityCard } from '@/components/events/ActivityCard';
import { ActivitiesStyles } from '@/components/events/ActivitiesStyles';
import { Icon } from '@/components/ui/Icon';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { EventsFilterBar } from '@/components/events/EventsFilterBar';
import { FiltersToggle } from '@/components/ui/FiltersToggle';

// État initial : l'URL prime si elle porte au moins une des 5 clés mémorisées (lien
// partageable, doit reproduire exactement ce qui a été partagé) ; sinon on restaure depuis
// localStorage. `quand`/`du`/`au` (la fenêtre de dates) sont toujours lus depuis l'URL
// seule, jamais mémorisés (docs/superpowers/specs/2026-07-27-memoriser-filtres-events-parties-design.md).
// Calculé en initialiseur paresseux de useState (pas dans un useEffect après montage) : un
// remontage client-side (navigation SPA vers une autre page puis retour sur /events) recrée
// l'état dès le tout premier rendu, sans repasser par un rendu intermédiaire à vide qu'un
// second effet pourrait re-persister avant que la restauration n'ait eu lieu (perte silencieuse
// du filtre mémorisé — jamais observée en rechargement complet, seulement en navigation SPA).
function computeInitialFilterState(): EventFilterState {
  const next = emptyFilterState();
  if (typeof window === 'undefined') return next;
  const q = new URLSearchParams(window.location.search);
  const storedKeys = ['filtre', 'cat', 'genre', 'type', 'membres'];
  if (storedKeys.some((k) => q.has(k))) {
    const initial = q.get('filtre');
    if (initial === 'competitions' || initial === 'animations' || initial === 'tout' || initial === 'cours') next.source = initial;
    const split = (k: string) => (q.get(k) ? q.get(k)!.split(',').filter(Boolean) : []);
    next.categories = new Set(split('cat'));
    next.genders = new Set(split('genre') as TournamentGender[]);
    next.kinds = new Set(split('type') as ClubEventKind[]);
    next.memberOnly = q.get('membres') === '1';
  } else {
    const pref = loadEventsFilterPref();
    if (pref) {
      next.source = pref.source;
      next.categories = new Set(pref.categories);
      next.genders = new Set(pref.genders);
      next.kinds = new Set(pref.kinds);
      next.memberOnly = pref.memberOnly;
    }
  }
  const quand = q.get('quand');
  if (quand === 'weekend' || quand === 'thisMonth' || quand === 'days30') next.when = quand;
  next.from = q.get('du') || null;
  next.to = q.get('au') || null;
  return next;
}

export function EventsClient() {
  const { club, loading } = useClub();
  const { th } = useTheme();
  // État de filtre unifié : source + facettes multi-sélection + fenêtre « Quand ».
  const [fstate, setFstate] = useState<EventFilterState>(computeInitialFilterState);
  const [catalogue, setCatalogue] = useState<{
    slug: string;
    tournaments: Tournament[];
    events: ClubEvent[];
    lessons: LessonSummary[];
    failures: string[];
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Un résultat conservé appartient toujours au club qui l'a chargé.
  const currentCatalogue = catalogue?.slug === club?.slug ? catalogue : null;
  const loadFailures = currentCatalogue?.failures ?? [];
  // Horloge unique : null au premier rendu (hydration-safe), pour countdowns, jauges et « Quand ».
  const [now, setNow] = useState<Date | null>(null);
  // Tiroir de filtres — mémorisé sur sa propre clé (cf. lib/events/eventsFilterPrefs.ts). Restauré en
  // effet, pas en initialiseur paresseux comme `fstate` : celui-ci doit précéder le premier
  // rendu (l'URL fait foi et le filtrage en dépend), alors qu'un tiroir qui s'ouvre puis se
  // referme au montage n'a aucune conséquence sur la liste — et une lecture de localStorage au
  // rendu est un risque de mismatch d'hydratation gratuit. Ouvert tant que rien n'est stocké.
  const [filtersOpen, setFiltersOpen] = useState(true);
  useEffect(() => { setFiltersOpen(loadEventsFiltersOpenPref()); }, []);

  // Reflète l'état des filtres dans l'URL (replaceState : pas d'entrée d'historique, lien
  // partageable) ET en mémoire (sauf `when`/`from`/`to`, cf. commentaire ci-dessus) — y compris
  // quand l'état initial vient de l'URL, pour qu'une prochaine visite sans query string le reprenne.
  useEffect(() => {
    const q = new URLSearchParams();
    if (fstate.source !== 'tout') q.set('filtre', fstate.source);
    if (fstate.categories.size) q.set('cat', [...fstate.categories].join(','));
    if (fstate.genders.size) q.set('genre', [...fstate.genders].join(','));
    if (fstate.kinds.size) q.set('type', [...fstate.kinds].join(','));
    if (fstate.memberOnly) q.set('membres', '1');
    if (fstate.when) q.set('quand', fstate.when);
    if (fstate.from) q.set('du', fstate.from);
    if (fstate.to) q.set('au', fstate.to);
    const qs = q.toString();
    window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
    saveEventsFilterPref({
      source: fstate.source,
      categories: [...fstate.categories],
      genders: [...fstate.genders],
      kinds: [...fstate.kinds],
      memberOnly: fstate.memberOnly,
    });
  }, [fstate]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setTimeout(tick, 0);
    const h = setInterval(tick, 60_000);
    return () => { clearTimeout(t); clearInterval(h); };
  }, []);

  useEffect(() => {
    if (!club) return;
    let cancelled = false;
    setRefreshing(true);
    Promise.allSettled([
      api.getClubTournaments(club.slug),
      api.getClubEvents(club.slug),
      api.getClubLessons(club.slug),
    ]).then((results) => {
      if (cancelled) return;
      const [nextTournaments, nextEvents, nextLessons] = results;
      const labels = ['tournois', 'animations', 'cours'];
      setCatalogue((previous) => {
        const retained = previous?.slug === club.slug ? previous : null;
        return {
          slug: club.slug,
          tournaments: nextTournaments.status === 'fulfilled' ? nextTournaments.value : retained?.tournaments ?? [],
          events: nextEvents.status === 'fulfilled' ? nextEvents.value : retained?.events ?? [],
          lessons: nextLessons.status === 'fulfilled' ? nextLessons.value : retained?.lessons ?? [],
          failures: results.flatMap((result, index) => result.status === 'rejected' ? [labels[index]] : []),
        };
      });
      setRefreshing(false);
    });
    return () => { cancelled = true; };
  }, [club?.slug, loadAttempt]);

  // Agenda complet (toutes sources) pour dériver facettes et compteurs ; puis filtrage.
  const allItems = useMemo(
    () => (currentCatalogue ? mergeAgenda(currentCatalogue.tournaments, currentCatalogue.events, currentCatalogue.lessons, new Date()) : null),
    [currentCatalogue],
  );
  const facets = useMemo(() => (allItems ? agendaFacets(allItems) : null), [allItems]);
  const counts = useMemo(
    () => (allItems && facets ? agendaCounts(allItems, fstate, now, facets) : null),
    [allItems, facets, fstate, now],
  );
  const items = useMemo(
    () => (allItems ? applyAgendaFilters(allItems, fstate, now ?? undefined) : null),
    [allItems, fstate, now],
  );
  const filterCount = eventsFilterCount(fstate);
  const hasActive = filterCount > 0;
  const toggleFilters = () => {
    setFiltersOpen((o) => {
      const next = !o;
      saveEventsFiltersOpenPref(next);
      return next;
    });
  };
  // Même geste que le « Effacer les filtres » du pied de la barre : tout à zéro, source comprise.
  const clearFilters = () => setFstate(emptyFilterState());

  if (loading || !club) {
    return <div style={{ minHeight: '100vh', background: th.bg, color: th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>Chargement…</div>;
  }

  // Badge sport sur les cartes uniquement si le club propose plusieurs sports.
  const multiSport = clubIsMultiSport(club);

  return (
    <Screen>
      <div className="ev-page" data-mode={th.mode} style={{
        '--ev-font': th.fontUI, '--ev-title': th.fontTitle,
        '--ev-text': th.text, '--ev-muted': th.textMute,
        '--ev-surface': th.surface, '--ev-line': th.line,
        '--ev-surface2': th.surface2, '--ev-line-strong': th.lineStrong,
        '--ev-accent': th.accent, '--ev-on-accent': th.onAccent,
      } as CSSProperties}>
        <ActivitiesStyles />
        <ClubNav club={club} />

        <header className="ev-intro">
          <div>
            <div className="ev-heading">
              <h1>Activités</h1>
              {allItems && allItems.length > 0 && <span className="ev-count" aria-label={`${loadFailures.length > 0 ? 'Au moins ' : ''}${allItems.length} activités à venir`}>{allItems.length}</span>}
            </div>
            <p>Tournois, animations et cours à venir.</p>
          </div>
          {facets && counts && (
            <FiltersToggle count={filterCount} open={filtersOpen} onToggle={toggleFilters}
              onClear={clearFilters} controlsId="events-filters-facets" />
          )}
        </header>

        <section className="ev-controls" aria-label="Choisir ses activités">
          {facets && counts && (
            <EventsFilterBar state={fstate} onChange={setFstate} facets={facets}
              counts={counts} resultCount={items?.length ?? null} filtersOpen={filtersOpen} />
          )}
        </section>

        <div className="ev-content">
          {loadFailures.length > 0 && (
            <div role="alert" className="ev-state">
              <Icon name="calendar" size={28} />
              <p>Impossible d’actualiser : {loadFailures.join(', ')}. Les activités affichées peuvent être incomplètes.</p>
              <button disabled={refreshing} onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                {refreshing ? 'Actualisation…' : 'Réessayer'}
              </button>
            </div>
          )}
          {items === null && (
            <div className="ev-loading" role="status" aria-label="Chargement des activités">
              <span className="ev-loading-label">Chargement…</span>
              <div className="ev-skeleton" aria-hidden="true" />
              <div className="ev-skeleton" aria-hidden="true" />
            </div>
          )}
          {loadFailures.length === 0 && items?.length === 0 && (
            <div className="ev-state">
              <Icon name="calendar" size={28} />
              {hasActive ? (
                <>
                  <p>Aucune activité ne correspond à vos filtres.</p>
                  <button onClick={clearFilters}>Effacer les filtres</button>
                </>
              ) : <p>Rien de prévu pour le moment.</p>}
            </div>
          )}
          {items && items.length > 0 && (
            <div className="ev-grid">
              {items.map((item) => (
                <ActivityCard
                  key={`${item.source}-${item.source === 'tournament' ? item.tournament.id : item.source === 'event' ? item.event.id : item.lesson.id}`}
                  item={item} timezone={club.timezone} now={now}
                  showSport={multiSport}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Screen>
  );
}
