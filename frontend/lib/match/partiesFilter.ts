// Le juge UNIQUE des critères de parties ouvertes : « cette partie passe-t-elle les filtres
// du joueur ? ». Module pur — aucune dépendance React, aucun accès à l'horloge ni au stockage
// (le « aujourd'hui » du club arrive en paramètre, comme dans lib/match/partiesWhen.ts).
//
// ⚠️ TROIS surfaces l'appellent et doivent rester d'accord : `/parties` (OpenMatches.tsx, la
// liste réglable), le Club-house (OpenMatchesShowcase.tsx, la section « Ça joue bientôt », sa
// PROPRE barre depuis le 2026-09-09) et palova.fr (DiscoverMatches.tsx, le rail national — sa
// seule dimension propre est la LOCALISATION, jugée à part dans `lib/club/discover.ts`). Les trois
// montent le même hook (`usePartiesFilters`) et la même barre (`MatchesFilterBar`) ; seule la
// PORTÉE de mémoire diffère (`club`/`clubhouse`/`discover`, `lib/match/partiesFilterPrefs.ts`). Les
// prédicats vivaient à la main dans OpenMatches.tsx ; les recopier ailleurs aurait fabriqué des
// calculs jumeaux — la classe de piège la plus coûteuse de ce projet (grilles d'horaires,
// finalize/replayRatings).
//
// ⚠️ Ce que ce module porte vraiment, ce sont les GARDES : un critère qu'aucun contrôle ne
// permet de défaire ne doit RIEN écarter, sinon la liste se vide en silence et rien à l'écran
// ne l'explique. Elles sont commentées une par une plus bas — ne pas les alléger.
//
// ⚠️ `matchesFilterCount` (MatchesFilterBar) répond à une AUTRE question : combien de facettes
// le joueur a RÉGLÉES (badge « Filtres · N » et bouton « Effacer »), y compris celles qu'une
// garde rend inertes — il doit rester possible d'effacer un critère qui n'écarte rien. Ne pas
// les fusionner.
//
// docs/superpowers/specs/2026-09-05-clubhouse-filtres-parties-design.md (origine du juge, deux
// surfaces) et docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md
// (troisième surface + portées de mémoire indépendantes + suppression du calcul jumeau de
// palova.fr).
import { rangesOverlap, fmtLevel } from '@/lib/level/levelMatch';
import {
  clubHasOffPeakHours, dayFilterActive, hourFilterActive, matchInWhen, todayKeyFor, whenChipLabel,
  WHEN_DEFAULT, type TimeOfDay, type WhenFilterState,
} from '@/lib/match/partiesWhen';
import type { PartiesFilterPref } from '@/lib/match/partiesFilterPrefs';
import type { OffPeakHours, OpenMatchGender } from '@/lib/api';

/** Les six critères, dans l'ordre de la barre de filtres de `/parties`. */
export interface PartiesFilterState {
  fMin: number;
  fMax: number;
  kindFilter: 'all' | 'competitive' | 'friendly';
  genderFilter: 'all' | 'WOMEN' | 'MIXED';
  availability: 'all' | 'free';
  sport: string;
  when: WhenFilterState;
}

export interface PartiesFilterContext {
  /** Le club classe-t-il ses joueurs ? Éteint, Niveau et Type de partie n'existent plus. */
  levelEnabled: boolean;
  /** Le joueur est-il connecté ? La puce Niveau n'existe QUE pour un connecté
   *  (`MatchesFilterBar.showLevel`) : sans cette garde, une fourchette mémorisée avant une
   *  déconnexion (même navigateur, même préférence stockée) écartait des parties pour un
   *  anonyme sans qu'aucun contrôle à l'écran ne permette de la défaire. */
  authenticated: boolean;
  /** Sports du club qui ouvrent des parties (`clubOpenMatchSports`). */
  sportOptions: { key: string; name: string }[];
  /** Fuseau de REPLI — celui du club dans une surface mono-club. Sur un rail multi-clubs,
   *  chaque partie porte le sien (`m.club.timezone`) et celui-ci ne sert qu'à une partie qui
   *  n'en déclare pas. */
  timezone: string;
  offPeakHours: OffPeakHours | null;
  /** Instant courant (ms). `null` tant que l'horloge de l'appelant n'a pas tiqué : jour et
   *  heure sont alors inertes, plutôt que de risquer un écart d'hydratation.
   *  ⚠️ C'est un INSTANT, pas une clé de jour : le jour se dérive PAR PARTIE, dans le fuseau
   *  de son club. Une clé unique jugerait tout le rail national sur le calendrier d'un seul
   *  club. */
  nowMs: number | null;
}

/** Le strict nécessaire à un jugement — type STRUCTUREL, pour que `OpenMatch` (club) comme
 *  `NationalOpenMatch` (vitrine) le satisfassent sans conversion. */
export interface FilterableMatch {
  startTime: string;
  endTime: string;
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
  competitive?: boolean;
  gender?: OpenMatchGender | null;
  full: boolean;
  sport?: { key: string; name: string };
  /** Club de la partie — présent sur le rail national (`NationalOpenMatch`), absent dans une
   *  surface mono-club. Seul son fuseau est lu. */
  club?: { timezone?: string | null } | null;
}

export interface ActivePartiesFilters {
  level: boolean;
  kind: boolean;
  gender: boolean;
  availability: boolean;
  sport: boolean;
  day: boolean;
  hour: boolean;
}

/** La tranche horaire réellement appliquée : « Creuses »/« Pleines » retombent sur « toute la
 *  journée » quand le club n'a réglé aucune plage creuse — SANS réécrire la préférence. */
function effectiveTimeOfDay(s: PartiesFilterState, ctx: PartiesFilterContext): TimeOfDay {
  const off = s.when.timeOfDay;
  if ((off === 'offPeak' || off === 'peak') && !clubHasOffPeakHours(ctx.offPeakHours)) return 'all';
  return off;
}

/** L'état « Quand » après garde — le seul que les prédicats doivent lire, et celui que la
 *  barre de filtres doit AFFICHER (montrer « Creuses » alors qu'on n'applique plus rien
 *  ferait accuser un filtre inerte). */
export function effectivePartiesWhen(s: PartiesFilterState, ctx: PartiesFilterContext): WhenFilterState {
  return { ...s.when, timeOfDay: effectiveTimeOfDay(s, ctx) };
}

/**
 * Quels critères écartent réellement des parties ? Chaque garde a sa raison, toutes la même
 * forme : un critère sans contrôle pour le défaire viderait la liste sans explication.
 */
export function activePartiesFilters(s: PartiesFilterState, ctx: PartiesFilterContext): ActivePartiesFilters {
  const when = effectivePartiesWhen(s, ctx);
  return {
    // ⚠️ Le club a coupé le classement : une fourchette mémorisée AVANT la coupure traîne
    // encore en préférence, et aucun contrôle n'est plus offert pour l'élargir. Même raison
    // pour la déconnexion : la puce Niveau n'existe que pour un connecté
    // (`MatchesFilterBar.showLevel`), donc un anonyme n'a aucun contrôle pour défaire une
    // fourchette mémorisée avant qu'il ne se déconnecte.
    level: ctx.levelEnabled && ctx.authenticated && (s.fMin > 1 || s.fMax < 8),
    // ⚠️ Même raison : Classée/Amicale ne se distinguent que par « le résultat compte-t-il
    // pour le niveau ? ». La facette disparaît avec le classement.
    kind: ctx.levelEnabled && s.kindFilter !== 'all',
    gender: s.genderFilter !== 'all',
    availability: s.availability !== 'all',
    // ⚠️ La facette Sport est masquée sous 2 options : un sport mémorisé qui n'est plus dans
    // l'offre du club (club changé, sport retiré) n'aurait aucun contrôle pour le défaire.
    sport: ctx.sportOptions.length > 1 && s.sport !== 'all' && ctx.sportOptions.some((o) => o.key === s.sport),
    // ⚠️ `nowMs` nul = horloge pas encore tiquée : on ne juge ni le jour ni l'heure.
    day: ctx.nowMs != null && dayFilterActive(when),
    hour: ctx.nowMs != null && hourFilterActive(when),
  };
}

export function anyPartiesFilterActive(s: PartiesFilterState, ctx: PartiesFilterContext): boolean {
  return Object.values(activePartiesFilters(s, ctx)).some(Boolean);
}

/** Cette partie passe-t-elle tous les critères actifs ? */
export function matchPassesFilters(m: FilterableMatch, s: PartiesFilterState, ctx: PartiesFilterContext): boolean {
  const on = activePartiesFilters(s, ctx);
  if (on.level && !rangesOverlap(m.targetLevelMin ?? null, m.targetLevelMax ?? null, s.fMin, s.fMax)) return false;
  if (on.kind && (m.competitive === false) !== (s.kindFilter === 'friendly')) return false;
  if (on.gender && (m.gender ?? null) !== s.genderFilter) return false;
  if (on.availability && m.full) return false;
  if (on.sport && m.sport?.key !== s.sport) return false;
  if ((on.day || on.hour) && ctx.nowMs != null) {
    const tz = m.club?.timezone || ctx.timezone;
    const ok = matchInWhen(
      m, { timezone: tz, offPeakHours: ctx.offPeakHours },
      effectivePartiesWhen(s, ctx), todayKeyFor(ctx.nowMs, tz),
    );
    if (!ok) return false;
  }
  return true;
}

/** Les parties conformes, dans l'ordre reçu (jamais réordonnées : « Ça joue bientôt » et
 *  `/parties` sont chronologiques, et un tri par proximité de niveau casse cette lecture). */
export function filterMatches<T extends FilterableMatch>(ms: T[], s: PartiesFilterState, ctx: PartiesFilterContext): T[] {
  if (!anyPartiesFilterActive(s, ctx)) return ms;
  return ms.filter((m) => matchPassesFilters(m, s, ctx));
}

/** Les critères MÉMORISÉS, en état de filtrage. ⚠️ Le JOUR n'est jamais mémorisé (une plage
 *  de jours stockée finit par vider la liste pour toujours) : il reste donc vide ici. */
export function prefToFilterState(pref: PartiesFilterPref): PartiesFilterState {
  return {
    fMin: pref.fMin,
    fMax: pref.fMax,
    kindFilter: pref.kindFilter,
    genderFilter: pref.genderFilter,
    availability: pref.availability,
    sport: pref.sport,
    when: { ...WHEN_DEFAULT, timeOfDay: pref.timeOfDay, hourFrom: pref.hourFrom, hourTo: pref.hourTo },
  };
}

/** Libellés courts des critères ACTIFS — sert la ligne de signal du Club-house (« Selon vos
 *  critères · … »). Un critère neutralisé par sa garde n'est jamais annoncé : l'annoncer
 *  ferait accuser un filtre qui n'écarte rien. */
export function partiesFilterSummary(s: PartiesFilterState, ctx: PartiesFilterContext): string[] {
  const on = activePartiesFilters(s, ctx);
  const out: string[] = [];
  if (on.level) out.push(`Niveau ${fmtLevel(s.fMin)}–${fmtLevel(s.fMax)}`);
  if (on.kind) out.push(s.kindFilter === 'friendly' ? 'Amicale' : 'Classée');
  if (on.gender) out.push(s.genderFilter === 'WOMEN' ? 'Féminine' : 'Mixte');
  if (on.availability) out.push('Places libres');
  if (on.sport) out.push(ctx.sportOptions.find((o) => o.key === s.sport)?.name ?? s.sport);
  if (on.day || on.hour) {
    const label = whenChipLabel(effectivePartiesWhen(s, ctx));
    if (label) out.push(label);
  }
  return out;
}
