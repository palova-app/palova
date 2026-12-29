import type { AgendaFilter } from '@/lib/events/events';
import type { TournamentGender, ClubEventKind } from '@/lib/api';

// Mémorise les filtres de /events (sauf la fenêtre « Quand », datée par nature — elle
// retombe toujours à vide à chaque visite pour ne jamais pointer sur une plage périmée).
// Stocké en localStorage, global (pas par club) : docs/superpowers/specs/2026-07-27-memoriser-filtres-events-parties-design.md

const KEY = 'palova:events-filters';

const SOURCES: AgendaFilter[] = ['tout', 'competitions', 'animations', 'cours'];
const GENDERS: TournamentGender[] = ['MEN', 'WOMEN', 'MIXED'];
const KINDS: ClubEventKind[] = ['MELEE', 'STAGE', 'SOIREE', 'INITIATION', 'AUTRE'];

export interface EventsFilterPref {
  source: AgendaFilter;
  categories: string[];
  genders: TournamentGender[];
  kinds: ClubEventKind[];
  memberOnly: boolean;
}

function valid(p: unknown): p is EventsFilterPref {
  if (p == null || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return typeof o.source === 'string' && SOURCES.includes(o.source as AgendaFilter)
    && Array.isArray(o.categories) && o.categories.every((c) => typeof c === 'string')
    && Array.isArray(o.genders) && o.genders.every((g) => GENDERS.includes(g as TournamentGender))
    && Array.isArray(o.kinds) && o.kinds.every((k) => KINDS.includes(k as ClubEventKind))
    && typeof o.memberOnly === 'boolean';
}

/** Dernier choix mémorisé, ou null (jamais réglé, SSR, ou JSON corrompu/invalide). */
export function loadEventsFilterPref(): EventsFilterPref | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Enregistre le choix courant (best-effort : un échec de stockage est ignoré). */
export function saveEventsFilterPref(pref: EventsFilterPref): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(KEY, JSON.stringify(pref)); }
  catch { /* quota / mode privé : on ignore */ }
}

// État ouvert/fermé du tiroir de filtres — clé DÉDIÉE, hors de EventsFilterPref (même choix
// que /parties, cf. lib/match/partiesFilterPrefs.ts) : l'objet mémorisé est écrit à chaque changement
// de filtre et relu comme « le joueur a réglé ses filtres » ; y glisser un booléen d'affichage
// mélangerait deux natures de préférence dans le même enregistrement (et invaliderait toute
// préférence existante puisque `valid()` rejette les objets incomplets).
const OPEN_KEY = 'palova:events-filters-open';

/** Ouvert par défaut (aucune préférence stockée) — préserve le comportement actuel (filtres
 * toujours visibles) pour tout visiteur qui n'a jamais touché le bouton. */
export function loadEventsFiltersOpenPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(OPEN_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

/** Enregistre l'état courant (best-effort : un échec de stockage est ignoré). */
export function saveEventsFiltersOpenPref(open: boolean): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(OPEN_KEY, open ? '1' : '0'); }
  catch { /* quota / mode privé : on ignore */ }
}
