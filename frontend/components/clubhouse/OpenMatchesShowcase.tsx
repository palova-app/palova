'use client';
import { OpenMatch, OffPeakHours, PlayingSide } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SectionHeader } from '@/components/clubhouse/SectionHeader';
import { AgendaRail } from '@/components/agenda/AgendaRail';
import { OpenMatchRailCard } from '@/components/match/OpenMatchRailCard';
import { useRailJoin, RailJoinClub } from '@/components/match/useRailJoin';
import { RailJoinModals } from '@/components/match/RailJoinModals';
import { usePartiesFilters } from '@/components/match/usePartiesFilters';
import { MatchesFilterBar, matchesFilterCount } from '@/components/match/MatchesFilterBar';
import { FiltersToggle } from '@/components/ui/FiltersToggle';
import { filterMatches, effectivePartiesWhen, type PartiesFilterContext } from '@/lib/match/partiesFilter';
import { alertHourBounds, type AlertHourBounds } from '@/lib/match/matchAlerts';

// Section vedette « Ça joue bientôt » : la carte de partie unique des rails
// (OpenMatchRailCard, sans en-tête club — contexte mono-club) sur le rail partagé. Le
// mini-terrain est tapable (useRailJoin gère avertissement niveau/adhésion, invite compte
// pour l'anonyme, patch optimiste) — cf. spec 2026-07-27 carte-partie-mini-terrain-join. Un
// tap hors des places libres → /parties/[id] (relatif, même hôte).
//
// Depuis le 2026-09-09, la section porte SA PROPRE barre de filtres (`usePartiesFilters({
// scope: 'clubhouse' })`, clé dédiée `palova:clubhouse-parties-filters`, tiroir replié par
// défaut) — elle ne relit plus les critères réglés sur /parties (mécanique « Selon vos
// critères / Tout voir » du 2026-09-05, abandonnée : elle déteignait sur cette section sans
// offrir aucun contrôle pour la défaire). Trois règles restent, INCHANGÉES :
//   1. le juge est PARTAGÉ avec /parties et palova.fr (lib/match/partiesFilter.ts) — jamais un
//      prédicat recopié ;
//   2. mes propres parties passent toujours (le filet) ;
//   3. si rien ne correspond, on le dit avec un état vide franc — une section qui s'efface en
//      silence est une panne qu'on ne diagnostique jamais.
// docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md

export function OpenMatchesShowcase({ matches, timezone, club, token, myLevel, isMember, viewerSide, levelEnabled, sportOptions, offPeakHours, now, alertHours }: {
  /** TOUTES les parties à venir du club — la coupe à 6 se fait ICI, après filtrage (couper
   *  d'abord filtrerait une liste déjà tronquée). */
  matches: OpenMatch[];
  timezone: string;
  club: RailJoinClub;
  token: string | null;
  /** Niveau Glicko (padel) du viewer — null si inconnu/anonyme. */
  myLevel: number | null;
  /** Le viewer est-il déjà membre ACTIF de CE club ? (le club-house est une page publique :
   *  un connecté peut la parcourir sans en être membre.) */
  isMember: boolean;
  /** Côté déclaré du viewer — sert la mention « ton côté » de la phrase d'équilibre. */
  viewerSide: PlayingSide | null;
  /** Le club classe-t-il ses joueurs ? Éteint, les critères Niveau et Type de partie
   *  mémorisés n'écartent plus rien (aucun contrôle ne permettrait de les défaire ici). */
  levelEnabled: boolean;
  /** Sports du club qui ouvrent des parties (`clubOpenMatchSports`) : juge du critère Sport
   *  ET de la pastille sport des cartes — les deux doivent dire la même chose. */
  sportOptions: { key: string; name: string }[];
  offPeakHours: OffPeakHours | null;
  /** Horloge du club-house (`null` au premier rendu) : sans elle, aucun filtre d'heure n'est
   *  appliqué — même précaution d'hydratation que /parties. */
  now: Date | null;
  /** Bornes horaires (heures pleines) de la grille « Quand », calculées côté serveur — même
   *  source que la feuille d'alerte (`ClubDetail.alertHours`). Absent/aberrant → repli 8h–23h
   *  (`alertHourBounds`). */
  alertHours?: AlertHourBounds | null;
}) {
  const { th } = useTheme();
  const j = useRailJoin({ token, viewerLevel: myLevel, myClubSlugs: isMember ? new Set([club.slug]) : new Set() });
  const f = usePartiesFilters({ scope: 'clubhouse', openByDefault: false });

  // Le fuseau vit à côté du club ici (prop distincte) : la feuille de participation affiche la
  // date et l'heure DU CLUB, il faut donc le lui porter avec lui.
  const joinClub = { ...club, timezone: club.timezone ?? timezone };
  if (matches.length === 0) return null;

  const ctx: PartiesFilterContext = {
    levelEnabled, authenticated: !!token, sportOptions, timezone, offPeakHours,
    nowMs: now == null ? null : now.getTime(),
  };
  const conforming = filterMatches(matches, f.state, ctx);
  const conformingIds = new Set(conforming.map((m) => m.id));
  // ⚠️ Le filet : la page d'accueil de mon club ne doit pas me cacher la partie que je joue
  // demain parce qu'elle est complète ou hors de ma fourchette. La carte porte son fanion
  // « Vous jouez » — le filet s'explique donc de lui-même, sans mention de plus.
  const kept = matches.filter((m) => m.viewerIsParticipant || m.viewerIsOrganizer || conformingIds.has(m.id));
  // ⚠️ On filtre AVANT de couper : couper d'abord filtrerait une liste déjà tronquée.
  const shown = kept.slice(0, 6);
  const count = `${shown.length} partie${shown.length > 1 ? 's' : ''}`;

  return (
    <section id="ch-matches">
      <SectionHeader title="Ça joue bientôt" count={count} action={{ label: 'Tout voir', href: '/parties' }} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -6 }}>
        <FiltersToggle count={matchesFilterCount({
          levelEnabled, authenticated: !!token, fMin: f.state.fMin, fMax: f.state.fMax,
          kindFilter: f.state.kindFilter, genderFilter: f.state.genderFilter,
          availability: f.state.availability, sportOptionCount: sportOptions.length,
          sportFilter: f.state.sport, when: f.state.when,
        })} open={f.open} onToggle={f.toggleOpen} controlsId="ch-matches-filters" />
      </div>
      {f.open && (
        <div id="ch-matches-filters" style={{ marginBottom: 10 }}>
          <MatchesFilterBar
            {...f.bar}
            levelEnabled={levelEnabled}
            authenticated={!!token}
            myLevel={myLevel}
            myLevelMin={myLevel != null ? Math.max(1, Math.round(myLevel) - 1) : null}
            myLevelMax={myLevel != null ? Math.min(8, Math.round(myLevel) + 1) : null}
            sportOptions={sportOptions}
            bounds={alertHourBounds(alertHours)}
            offPeakHours={offPeakHours}
            when={effectivePartiesWhen(f.state, ctx)}
            resultCount={shown.length}
          />
        </div>
      )}
      {shown.length === 0 ? (
        <div style={{ padding: '18px 0 6px', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
          Aucune partie ne correspond à vos filtres.
        </div>
      ) : (
        <AgendaRail desktopColumns="360px" mobileColumns="310px" desktopRows={1}
          prevLabel="Parties précédentes" nextLabel="Parties suivantes">
          {shown.map((m) => (
            <OpenMatchRailCard key={m.id} match={j.applyPatch(m)} href={`/parties/${m.id}`} timezone={timezone}
              viewerIsParticipant={m.viewerIsParticipant || m.viewerIsOrganizer || j.patched.has(m.id)}
              busy={j.busyId === m.id}
              viewerLevel={myLevel} viewerSide={viewerSide} showSport={sportOptions.length > 1}
              onJoinFree={(team, slot) => j.requestJoin(m, joinClub, { team, slot })} />
          ))}
        </AgendaRail>
      )}
      <RailJoinModals j={j} />
    </section>
  );
}
