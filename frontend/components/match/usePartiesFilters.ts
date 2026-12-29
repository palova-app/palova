'use client';
import { useEffect, useRef, useState } from 'react';
import type { MatchesFilterBarProps, AvailabilityFilter, KindFilter, GenderFilter } from '@/components/match/MatchesFilterBar';
import type { PartiesFilterState } from '@/lib/match/partiesFilter';
import { WHEN_DEFAULT, type DayPreset, type TimeOfDay, type WhenFilterState } from '@/lib/match/partiesWhen';
import {
  loadPartiesFilterPref, savePartiesFilterPref,
  loadPartiesFiltersOpenPref, savePartiesFiltersOpenPref,
  type PartiesFilterPref, type PartiesFilterScope,
} from '@/lib/match/partiesFilterPrefs';

// L'état des SEPT critères de parties + leur persistance + le tiroir, partagé par les trois
// surfaces qui montent MatchesFilterBar : /parties (OpenMatches), le Club-house
// (OpenMatchesShowcase) et l'accueil palova.fr (DiscoverMatches).
//
// ⚠️ Il vit à côté de la barre, pas dans lib/ : il dépend du type de ses props, et un module
// de lib/ qui importe un composant est un cycle qui attend. Précédent : useRailJoin.
//
// ⚠️ Recopier cet état dans une surface de plus fabriquerait des calculs jumeaux — la classe
// de piège la plus coûteuse du projet. Une surface neuve appelle ce hook, point.
//
// docs/superpowers/specs/2026-09-09-filtres-parties-trois-surfaces-design.md

/** Les props de MatchesFilterBar que le hook porte lui-même (valeurs + gestes). L'appelant
 *  complète avec ce que seul son contexte connaît : levelEnabled, authenticated, myLevel,
 *  sportOptions, bounds, offPeakHours, when EFFECTIF et resultCount. */
export type PartiesFilterBarState = Pick<MatchesFilterBarProps,
  | 'fMin' | 'fMax' | 'onLevelChange'
  | 'kindFilter' | 'onKindChange'
  | 'genderFilter' | 'onGenderChange'
  | 'availability' | 'onAvailabilityChange'
  | 'sportFilter' | 'onSportChange'
  | 'onDayPresetChange' | 'onDayRangeChange' | 'onTimeOfDayChange' | 'onHourRangeChange'
  | 'onClearAll'>;

export interface UsePartiesFiltersOptions {
  scope: PartiesFilterScope;
  /** Tiroir ouvert quand rien n'est mémorisé. /parties n'a plus de tiroir (`true`), le
   *  Club-house et palova.fr ouvrent repliés (`false`). */
  openByDefault: boolean;
  /** Centre la fourchette sur ±1 autour du niveau du joueur tant qu'il n'a rien réglé
   *  lui-même. ⚠️ `/parties` SEULEMENT (décision d'Emil du 2026-09-05, ne pas re-proposer
   *  ailleurs) : une vitrine ne doit pas se restreindre toute seule. */
  autoLevel?: boolean;
  myLevel?: number | null;
}

export interface PartiesFiltersHandle {
  /** Les sept critères, prêts pour `filterMatches`. */
  state: PartiesFilterState;
  bar: PartiesFilterBarState;
  open: boolean;
  toggleOpen: () => void;
}

export function usePartiesFilters(opts: UsePartiesFiltersOptions): PartiesFiltersHandle {
  const { scope, openByDefault, autoLevel = false, myLevel = null } = opts;
  const [fMin, setFMin] = useState(1);
  const [fMax, setFMax] = useState(8);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [availability, setAvailability] = useState<AvailabilityFilter>('all');
  const [sportFilter, setSportFilter] = useState('all');
  const [dayPreset, setDayPreset] = useState<DayPreset | null>(null);
  const [dayFrom, setDayFrom] = useState<string | null>(null);
  const [dayTo, setDayTo] = useState<string | null>(null);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('all');
  const [hourFrom, setHourFrom] = useState<string | null>(null);
  const [hourTo, setHourTo] = useState<string | null>(null);
  const [open, setOpen] = useState(openByDefault);

  // ⚠️ Lecture du stockage en EFFET, jamais au rendu : localStorage n'existe pas côté serveur,
  // et un état initial différent produirait un écart d'hydratation.
  const touched = useRef(false);
  useEffect(() => {
    setOpen(loadPartiesFiltersOpenPref(scope, openByDefault));
    const pref = loadPartiesFilterPref(scope);
    if (!pref) return;
    touched.current = true;
    setFMin(pref.fMin); setFMax(pref.fMax);
    setKindFilter(pref.kindFilter); setGenderFilter(pref.genderFilter);
    setAvailability(pref.availability); setSportFilter(pref.sport);
    // ⚠️ Le JOUR n'est jamais mémorisé (lib/match/partiesFilterPrefs.ts) : une plage de jours
    // stockée finit par vider la liste pour toujours, sans cause visible.
    setTimeOfDay(pref.timeOfDay); setHourFrom(pref.hourFrom); setHourTo(pref.hourTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!autoLevel || touched.current || myLevel == null) return;
    setFMin(Math.max(1, Math.round(myLevel) - 1));
    setFMax(Math.min(8, Math.round(myLevel) + 1));
  }, [autoLevel, myLevel]);

  // Chaque geste réécrit la préférence COMPLÈTE — jamais l'auto-centrage, qui ne doit pas se
  // faire passer pour un choix explicite.
  const persist = (over: Partial<PartiesFilterPref>) => {
    savePartiesFilterPref({
      fMin, fMax, kindFilter, genderFilter, availability, sport: sportFilter,
      timeOfDay, hourFrom, hourTo, ...over,
    }, scope);
  };

  const bar: PartiesFilterBarState = {
    fMin,
    fMax,
    onLevelChange: (min, max) => {
      touched.current = true;
      setFMin(min); setFMax(max);
      persist({ fMin: min, fMax: max });
    },
    kindFilter,
    onKindChange: (k) => { setKindFilter(k); persist({ kindFilter: k }); },
    genderFilter,
    onGenderChange: (g) => { setGenderFilter(g); persist({ genderFilter: g }); },
    availability,
    onAvailabilityChange: (a) => { setAvailability(a); persist({ availability: a }); },
    sportFilter,
    onSportChange: (s) => { setSportFilter(s); persist({ sport: s }); },
    // Jour : jamais persisté. « Toutes » efface aussi la plage — même geste que la puce.
    onDayPresetChange: (p) => { setDayPreset(p); setDayFrom(null); setDayTo(null); },
    onDayRangeChange: (f, t) => { setDayPreset(null); setDayFrom(f); setDayTo(t); },
    // Heure : persistée. Tranche et plage sont le MÊME AXE, jamais les deux à la fois.
    onTimeOfDayChange: (t) => {
      setTimeOfDay(t); setHourFrom(null); setHourTo(null);
      persist({ timeOfDay: t, hourFrom: null, hourTo: null });
    },
    onHourRangeChange: (f, t) => {
      setTimeOfDay('all'); setHourFrom(f); setHourTo(t);
      persist({ timeOfDay: 'all', hourFrom: f, hourTo: t });
    },
    onClearAll: () => {
      touched.current = true;
      setFMin(1); setFMax(8); setKindFilter('all'); setGenderFilter('all');
      setAvailability('all'); setSportFilter('all');
      setDayPreset(null); setDayFrom(null); setDayTo(null);
      setTimeOfDay('all'); setHourFrom(null); setHourTo(null);
      savePartiesFilterPref({
        fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all',
        sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null,
      }, scope);
    },
  };

  const when: WhenFilterState = { ...WHEN_DEFAULT, dayPreset, dayFrom, dayTo, timeOfDay, hourFrom, hourTo };

  return {
    state: { fMin, fMax, kindFilter, genderFilter, availability, sport: sportFilter, when },
    bar,
    open,
    toggleOpen: () => setOpen((o) => { const next = !o; savePartiesFiltersOpenPref(scope, next); return next; }),
  };
}
