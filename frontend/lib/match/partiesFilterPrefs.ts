// Mémorise les 4 filtres de /parties (niveau, type de partie, genre, disponibilité) en
// localStorage, global (pas par club).
// docs/superpowers/specs/2026-07-27-memoriser-filtres-events-parties-design.md
// docs/superpowers/specs/2026-07-29-parties-liste-unique-design.md

import { TIME_OF_DAY_VALUES, type TimeOfDay } from '@/lib/match/partiesWhen';

/** Les trois surfaces qui portent la barre de filtres de parties. Leurs réglages sont
 *  INDÉPENDANTS (décision d'Emil du 2026-09-09) : régler l'un ne touche pas les autres.
 *  ⚠️ Global, jamais par club : un critère sans objet dans le club visité (sport absent de
 *  son offre, niveau chez un club sans classement) est déjà neutralisé par les gardes
 *  d'`activePartiesFilters`. Une clé par club multiplierait les réglages à refaire sans rien
 *  protéger. */
export type PartiesFilterScope = 'club' | 'clubhouse' | 'discover';

const KEYS: Record<PartiesFilterScope, { pref: string; open: string }> = {
  club: { pref: 'palova:parties-filters', open: 'palova:parties-filters-open' },
  clubhouse: { pref: 'palova:clubhouse-parties-filters', open: 'palova:clubhouse-parties-filters-open' },
  discover: { pref: 'palova:discover-parties-filters', open: 'palova:discover-parties-filters-open' },
};

export interface PartiesFilterPref {
  fMin: number;
  fMax: number;
  kindFilter: 'all' | 'competitive' | 'friendly';
  genderFilter: 'all' | 'WOMEN' | 'MIXED';
  availability: 'all' | 'free';
  /** 'all' ou une clé de sport. Le club n'est pas connu ici : une clé qui ne correspond à
   *  aucun sport du club est retombée sur « tous » par le CONSOMMATEUR (OpenMatches) —
   *  la facette étant masquée sous 2 sports, un filtre orphelin viderait sinon la liste
   *  sans qu'aucun contrôle ne permette de le défaire. */
  sport: string;
  /** Tranche horaire du filtre « Quand » — SEUL le côté HEURE est mémorisé (le jour ne l'est
   *  jamais : une plage de jours mémorisée finirait par vider la liste pour toujours, sans
   *  qu'aucune cause ne soit visible). Une plage custom (hourFrom/hourTo non null) prime sur
   *  cette valeur. ⚠️ Le type ET la liste de valeurs viennent de lib/match/partiesWhen.ts : les
   *  redéclarer ici ferait diverger les deux au premier ajout (c'est arrivé avec 'offPeak'). */
  timeOfDay: TimeOfDay;
  hourFrom: string | null; // 'HH:mm'
  hourTo: string | null;
}

// `availability` (2026-07), `sport` (2026-08-23) puis `timeOfDay`/`hourFrom`/`hourTo`
// (2026-09-01) sont arrivés après les autres filtres : une préférence déjà stockée ne les
// porte pas et doit rester VALIDE (repli 'all'/null), sinon tous les joueurs qui avaient
// réglé leurs filtres les perdent silencieusement au premier chargement. Ne JAMAIS durcir
// `valid()` sur un champ neuf.
type StoredPref = Omit<PartiesFilterPref, 'availability' | 'sport' | 'timeOfDay' | 'hourFrom' | 'hourTo'>
  & { availability?: 'all' | 'free'; sport?: string; timeOfDay?: PartiesFilterPref['timeOfDay']; hourFrom?: string | null; hourTo?: string | null };

function valid(p: unknown): p is StoredPref {
  if (p == null || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return typeof o.fMin === 'number' && Number.isFinite(o.fMin)
    && typeof o.fMax === 'number' && Number.isFinite(o.fMax)
    && o.fMin >= 1 && o.fMax <= 8 && o.fMin <= o.fMax
    && (o.kindFilter === 'all' || o.kindFilter === 'competitive' || o.kindFilter === 'friendly')
    && (o.genderFilter === 'all' || o.genderFilter === 'WOMEN' || o.genderFilter === 'MIXED')
    && (o.availability === undefined || o.availability === 'all' || o.availability === 'free')
    && (o.sport === undefined || typeof o.sport === 'string')
    && (o.timeOfDay === undefined || TIME_OF_DAY_VALUES.includes(o.timeOfDay as TimeOfDay))
    && (o.hourFrom === undefined || o.hourFrom === null || typeof o.hourFrom === 'string')
    && (o.hourTo === undefined || o.hourTo === null || typeof o.hourTo === 'string');
}

/** Dernier choix mémorisé, ou null (jamais réglé, SSR, ou JSON corrompu/invalide). */
export function loadPartiesFilterPref(scope: PartiesFilterScope = 'club'): PartiesFilterPref | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEYS[scope].pref);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return valid(parsed)
      ? {
          ...parsed,
          availability: parsed.availability ?? 'all',
          sport: parsed.sport ?? 'all',
          timeOfDay: parsed.timeOfDay ?? 'all',
          hourFrom: parsed.hourFrom ?? null,
          hourTo: parsed.hourTo ?? null,
        }
      : null;
  } catch {
    return null;
  }
}

/** Enregistre le choix courant (best-effort : un échec de stockage est ignoré). */
export function savePartiesFilterPref(pref: PartiesFilterPref, scope: PartiesFilterScope = 'club'): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(KEYS[scope].pref, JSON.stringify(pref)); }
  catch { /* quota / mode privé : on ignore */ }
}

// État ouvert/fermé du tiroir de filtres — mémorisé EN DEHORS de PartiesFilterPref (clé
// dédiée), volontairement : coupler ce booléen au même objet ferait passer filterTouchedRef à
// `true` (dans OpenMatches.tsx) au simple clic du tiroir, gelant l'auto-centrage niveau d'un
// joueur qui n'a jamais réglé son niveau lui-même.

/** État du tiroir de filtres. ⚠️ `dflt` est FOURNI PAR L'APPELANT et diffère par surface :
 *  la rangée de /parties n'a plus de tiroir depuis le 2026-09-01, le Club-house et palova.fr
 *  ouvrent repliés. */
export function loadPartiesFiltersOpenPref(scope: PartiesFilterScope, dflt: boolean): boolean {
  if (typeof window === 'undefined') return dflt;
  try {
    const raw = window.localStorage.getItem(KEYS[scope].open);
    return raw === null ? dflt : raw === '1';
  } catch {
    return dflt;
  }
}

export function savePartiesFiltersOpenPref(scope: PartiesFilterScope, open: boolean): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(KEYS[scope].open, open ? '1' : '0'); }
  catch { /* quota / mode privé : on ignore */ }
}

// État ouvert/fermé du PANNEAU D'ALERTES (clé dédiée, distincte du tiroir de filtres ci-dessus,
// et non scopée par portée — les alertes ne vivent que sur /parties) — les deux se
// replient/déplient indépendamment. Replié par DÉFAUT
// (contrairement au tiroir de filtres) : c'est tout l'objet de la refonte du 2026-08-03
// (docs/superpowers/specs/2026-08-03-alertes-recurrentes-design.md) — sortir les alertes du
// flux, le badge du bouton suffit à signaler leur existence.
const ALERTS_OPEN_KEY = 'palova:parties-alerts-open';

export function loadPartiesAlertsOpenPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ALERTS_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePartiesAlertsOpenPref(open: boolean): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(ALERTS_OPEN_KEY, open ? '1' : '0'); }
  catch { /* quota / mode privé : on ignore */ }
}
