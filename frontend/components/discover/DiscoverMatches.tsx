'use client';
import { useEffect, useMemo, useState } from 'react';
import { api, NationalOpenMatch, MyRating, PlayingSide } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { FiltersToggle } from '@/components/ui/FiltersToggle';
import { OpenMatchRailCard } from '@/components/match/OpenMatchRailCard';
import { clubHref } from '@/lib/session/postAuth';
import { filterMatchesByLocation, sortMatchesByDistance, LocationQuery } from '@/lib/club/discover';
import { AgendaRail } from '@/components/agenda/AgendaRail';
import { useRailJoin } from '@/components/match/useRailJoin';
import { RailJoinModals } from '@/components/match/RailJoinModals';
import { usePartiesFilters } from '@/components/match/usePartiesFilters';
import { MatchesFilterBar, matchesFilterCount } from '@/components/match/MatchesFilterBar';
import { filterMatches, effectivePartiesWhen, type PartiesFilterContext } from '@/lib/match/partiesFilter';
import { alertHourBounds } from '@/lib/match/matchAlerts';

// Rail de découverte, pas un flux exhaustif : on plafonne l'affichage (comme les autres
// rails de la vitrine — OpenMatchesShowcase à 6, UpcomingTournaments à 4). ⚠️ Le plafond
// SAUTE dès que le lecteur déplie la section (« Tout voir », porté par AgendaRail) : la coupe
// est une mise en avant, jamais une limite qu'on impose en silence.
const MAX_VISIBLE = 9;

// Section « Ça joue bientôt » de l'accueil : étagère 2 lignes de parties ouvertes nationales
// (GET /api/open-matches/national, chargées par le parent) filtrées par localisation + les
// six critères partagés, puis triées par distance. Pur côté données — `matches`/`location`/
// `coords`/`now` arrivent en props, l'état des filtres est local à ce composant. `onCount`
// (optionnel) reporte au parent le nombre de cartes affichées après filtrage — pas appelé
// tant que `matches`/`now` ne sont pas chargés (compteur inconnu).
//
// Depuis le 2026-09-09, la barre de filtres (`MatchesFilterBar`) et son juge
// (`lib/match/partiesFilter.ts`) sont PARTAGÉS avec /parties et le Club-house
// (`usePartiesFilters({ scope: 'discover' })`, clé dédiée `palova:discover-parties-filters`,
// tiroir replié par défaut). L'ancien tiroir de facettes maison (Sport/Quand/Type/Genre +
// `LevelFacetGroup`) et `filterNationalMatches`/`partiesFilterCount`/`partiesStateToStored` de
// `lib/club/discover.ts` sont supprimés — c'était le calcul jumeau qui a motivé ce chantier. Seule
// dimension propre à ce rail, gardée dans `lib/club/discover.ts` : la LOCALISATION
// (`filterMatchesByLocation`), qui n'a aucun sens dans un club.
// docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md
export function DiscoverMatches({
  matches,
  location,
  coords,
  now,
  onSeeClubs,
  onCount,
  myClubSlugs,
  viewerUserId,
  favoriteSlugs,
}: {
  matches: NationalOpenMatch[] | null;
  location: LocationQuery;
  coords: { lat: number; lng: number } | null;
  now: Date | null;
  onSeeClubs: () => void;
  onCount?: (n: number) => void;
  /** Slugs des clubs dont le viewer est déjà membre — annonce l'adhésion silencieuse au join. */
  myClubSlugs?: Set<string> | null;
  /** Id du joueur connecté — dérive « déjà dans cette partie » (la route nationale ne renvoie
   * pas viewerIsParticipant, contrairement à la route club-scopée). */
  viewerUserId?: string | null;
  /** Slugs des clubs épinglés par le joueur — groupe favori en tête des résultats, même
   * quand la distance ordonne le reste (« près de moi » actif). */
  favoriteSlugs?: Set<string> | null;
}) {
  const { th } = useTheme();
  const { token } = useAuth();
  const [rating, setRating] = useState<MyRating | null>(null);
  const [viewerSide, setViewerSide] = useState<PlayingSide | null>(null);
  // « Tout voir » : le plafond saute ET le rail devient une grille (état de la VISITE, jamais
  // mémorisé — comme le « Tout voir » du Club-house, cf. spec 2026-09-05). ⚠️ Le plancher de
  // colonne passé au rail déplié est 300px, pas les 360 de l'étagère : la carte tient dès
  // 310px (sa largeur mobile), et c'est ce plancher qui décide du NOMBRE de colonnes — à 340
  // la grille retombait à 2 colonnes sur 1280px, là où Tournois et Clubs en donnent 3.
  const [expanded, setExpanded] = useState(false);
  const j = useRailJoin({ token, viewerLevel: rating?.level ?? null, myClubSlugs: myClubSlugs ?? new Set() });
  // ⚠️ L'état des filtres, leur mémoire et le geste « Effacer » vivent dans le hook PARTAGÉ
  // avec /parties et le Club-house. Ne jamais les réécrire ici.
  const f = usePartiesFilters({ scope: 'discover', openByDefault: false });

  useEffect(() => {
    if (!token) { setRating(null); setViewerSide(null); return; }
    api.getMyRating(token, 'padel').then(setRating).catch(() => setRating(null));
    api.getMyProfile(token).then((p) => setViewerSide(p.playingSide)).catch(() => setViewerSide(null));
  }, [token]);

  // Rail cross-club : aucun club ne fait autorité sur « quels sports existent ici ». Les
  // options sont donc les sports DISTINCTS du flux chargé, dans l'ordre de première
  // apparition. Sous 2 sports la facette Sport de la barre se masque d'elle-même.
  const sportOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of matches ?? []) if (!seen.has(m.sport.key)) seen.set(m.sport.key, m.sport.name);
    return [...seen].map(([key, name]) => ({ key, name }));
  }, [matches]);

  const myLevel = rating?.level ?? null;
  const myLevelMin = myLevel != null ? Math.max(1, Math.round(myLevel) - 1) : null;
  const myLevelMax = myLevel != null ? Math.min(8, Math.round(myLevel) + 1) : null;

  // ⚠️ Rail multi-clubs : aucun club ne fait autorité. Le fuseau du contexte n'est qu'un
  // repli — chaque partie porte le sien (`m.club.timezone`) et le juge s'en sert. Les heures
  // creuses, elles, ne sont pas dans le flux national : `null` masque Creuses/Pleines, la
  // garde `clubHasOffPeakHours` s'en charge.
  const filterCtx: PartiesFilterContext = {
    levelEnabled: true, authenticated: !!token, sportOptions, timezone: 'Europe/Paris', offPeakHours: null,
    nowMs: now == null ? null : now.getTime(),
  };
  const conformingIds = new Set(filterMatches(matches ?? [], f.state, filterCtx).map((m) => m.id));
  // ⚠️ Le filet, comme sur les deux autres surfaces : ma propre partie ne disparaît jamais
  // derrière un critère. La route nationale ne renvoie pas `viewerIsParticipant` — il se
  // dérive des joueurs, exactement comme pour les cartes.
  const isMine = (m: NationalOpenMatch) =>
    viewerUserId != null && m.players.some((p) => p.userId === viewerUserId);
  const kept = (matches ?? []).filter((m) => isMine(m) || conformingIds.has(m.id));

  // `ranked` reste `null` tant que `matches`/`now` ne sont pas chargés (compteur inconnu) —
  // calculé AVANT les hooks ci-dessous pour respecter les règles des hooks (ils doivent être
  // appelés à chaque rendu, jamais conditionnellement, donc avant l'early return plus bas).
  // ⚠️ On classe TOUT, puis on coupe : `rankedAll.length` est ce que le bouton « Tout voir »
  // annonce, et il serait faux s'il portait sur une liste déjà tronquée.
  const rankedAll = matches != null && now != null
    ? sortMatchesByDistance(filterMatchesByLocation(kept, location), coords, favoriteSlugs ?? new Set())
    : null;
  const ranked = rankedAll == null ? null : (expanded ? rankedAll : rankedAll.slice(0, MAX_VISIBLE));

  useEffect(() => {
    if (ranked) onCount?.(ranked.length);
  }, [ranked?.length, onCount]);

  if (matches == null || now == null) {
    return (
      <div style={{ padding: '40px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
        Chargement…
      </div>
    );
  }

  const list = ranked ?? [];
  const count = `${list.length} partie${list.length > 1 ? 's' : ''}`;

  return (
    <>
      <FiltersToggle count={matchesFilterCount({
        levelEnabled: true, authenticated: !!token, fMin: f.state.fMin, fMax: f.state.fMax,
        kindFilter: f.state.kindFilter, genderFilter: f.state.genderFilter,
        availability: f.state.availability, sportOptionCount: sportOptions.length,
        sportFilter: f.state.sport, when: f.state.when,
      })} open={f.open} onToggle={f.toggleOpen} controlsId="parties-facets" />
      {f.open && (
        <div id="parties-facets" style={{ padding: '4px 20px 0', width: '100%' }}>
          <MatchesFilterBar
            {...f.bar}
            levelEnabled
            authenticated={!!token}
            myLevel={myLevel}
            myLevelMin={myLevelMin}
            myLevelMax={myLevelMax}
            sportOptions={sportOptions}
            bounds={alertHourBounds(null)}
            offPeakHours={null}
            when={effectivePartiesWhen(f.state, filterCtx)}
            resultCount={list.length}
          />
        </div>
      )}

      <div style={{ padding: '8px 20px 0', width: '100%' }}>
        {list.length === 0 ? (
          <div style={{ padding: '18px 0 6px', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
            <div>Aucune partie ne correspond pour le moment.</div>
            <button
              onClick={onSeeClubs}
              style={{
                marginTop: 14, border: 'none', cursor: 'pointer', borderRadius: 999, padding: '10px 20px',
                fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, background: th.accent, color: th.onAccent,
              }}
            >
              Voir les clubs →
            </button>
          </div>
        ) : (
          <AgendaRail countLabel={count} desktopColumns="360px" mobileColumns="310px" desktopRows={1}
            prevLabel="Parties précédentes" nextLabel="Parties suivantes"
            expanded={expanded} onToggleExpanded={() => setExpanded((v) => !v)}
            expandedMin="300px" total={rankedAll?.length}>
            {list.map((r) => (
              <OpenMatchRailCard key={r.match.id} match={j.applyPatch(r.match)} club={r.match.club} distanceKm={r.distanceKm}
                timezone={r.match.club.timezone} href={clubHref(r.match.club.slug, `/parties/${r.match.id}`)}
                viewerIsParticipant={isMine(r.match) || j.patched.has(r.match.id)}
                busy={j.busyId === r.match.id}
                viewerLevel={myLevel} viewerSide={viewerSide} showSport={sportOptions.length > 1}
                onJoinFree={(team, slot) => j.requestJoin(r.match, r.match.club, { team, slot })} />
            ))}
          </AgendaRail>
        )}
      </div>
      <RailJoinModals j={j} />
    </>
  );
}
