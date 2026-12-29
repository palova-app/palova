import type { NationalOpenMatch } from '@/lib/api';
import { distanceKm } from '@/lib/tournament/tournamentCalendar';
import { norm } from '@/lib/admin/members';

// Helpers purs de la section « Ça joue bientôt » de l'accueil (palova.fr) : localisation +
// tri par distance sur les parties ouvertes nationales (GET /api/open-matches/national), plus
// les filtres Clubs et « Mes clubs » de la même page. Le filtrage date/niveau/type/genre/sport
// des parties est parti dans `lib/match/partiesFilter.ts` le 2026-09-09 (Task 6 du plan
// « filtres-parties-trois-surfaces ») — cf. `filterMatchesByLocation` ci-dessous.

/** Requête de localisation parsée : ville OU codes département (exclusifs). */
export interface LocationQuery { city: string | null; deptCodes: string[] }

/** Clé localStorage du texte de recherche par lieu de /decouvrir (ville / CP / département) —
 *  mémorisé d'une session à l'autre ; la géoloc « Autour de moi » n'est jamais rejouée. */
export const DISCOVER_LOCATION_KEY = 'palova:discover-location';

/** « Ville, code postal ou département » : un CP est réduit à son département (97x → 3 chiffres,
 *  Corse 20xxx → 2A+2B) ; un code 2-3 chiffres passe tel quel ; sinon recherche par nom. */
export function parseLocationQuery(q: string): LocationQuery {
  const t = q.trim();
  if (!t) return { city: null, deptCodes: [] };
  if (/^\d{5}$/.test(t)) {
    if (t.startsWith('20')) return { city: null, deptCodes: ['2A', '2B'] };
    if (t.startsWith('97')) return { city: null, deptCodes: [t.slice(0, 3)] };
    return { city: null, deptCodes: [t.slice(0, 2)] };
  }
  if (/^2[abAB]$/.test(t)) return { city: null, deptCodes: [t.toUpperCase()] };
  if (t === '20') return { city: null, deptCodes: ['2A', '2B'] };
  if (/^\d{2,3}$/.test(t)) return { city: null, deptCodes: [t] };
  return { city: t, deptCodes: [] };
}

export interface RankedMatch {
  match: NationalOpenMatch;
  distanceKm: number | null;
}

/**
 * La seule dimension de filtre PROPRE au rail national : où ça joue. Elle ne vient pas du
 * tiroir de facettes mais de la barre de recherche de l'accueil, et n'a aucun sens dans un
 * club — c'est pour ça qu'elle vit ici et non dans le juge partagé.
 *
 * ⚠️ Tout le reste (niveau, type, genre, places, sport, quand) est jugé par
 * `lib/match/partiesFilter.ts`, PARTAGÉ avec /parties et le Club-house. Ne jamais réécrire un de
 * ces prédicats ici : c'est exactement le calcul jumeau supprimé le 2026-09-09.
 */
export function filterMatchesByLocation(
  matches: NationalOpenMatch[], location: LocationQuery,
): NationalOpenMatch[] {
  const { city, deptCodes } = location;
  const needle = city ? norm(city) : null;
  if (!deptCodes.length && !needle) return matches;
  return matches.filter((m) => {
    if (deptCodes.length) {
      return m.club.departmentCode != null && deptCodes.includes(m.club.departmentCode.toUpperCase());
    }
    return (m.club.city != null && norm(m.club.city).includes(needle!))
      || (m.club.department != null && norm(m.club.department).includes(needle!));
  });
}

/**
 * Trie par distance croissante (nulls — pas de géoloc visiteur ou pas de coords club —
 * en fin, tiebreak `startTime`, miroir `applyFilters` de tournamentCalendar.ts). Sans
 * `coords`, l'ordre d'entrée est conservé et `distanceKm` vaut `null` partout. Les clubs de
 * `favoriteSlugs` forment un premier groupe (mêmes règles de tri) : le favori prime donc sur
 * la distance, y compris quand `coords` est fourni. Sans favori (défaut), comportement
 * identique à avant.
 */
export function sortMatchesByDistance(
  matches: NationalOpenMatch[],
  coords: { lat: number; lng: number } | null,
  favoriteSlugs: Set<string> = new Set(),
): RankedMatch[] {
  const rank = (list: NationalOpenMatch[]): RankedMatch[] => {
    const ranked: RankedMatch[] = list.map((match) => {
      const hasCoords = coords != null && match.club.latitude != null && match.club.longitude != null;
      return {
        match,
        distanceKm: hasCoords ? distanceKm(coords!, { lat: match.club.latitude!, lng: match.club.longitude! }) : null,
      };
    });
    if (!coords) return ranked;
    ranked.sort((a, b) => {
      if (a.distanceKm == null && b.distanceKm == null) return a.match.startTime.localeCompare(b.match.startTime);
      if (a.distanceKm == null) return 1;
      if (b.distanceKm == null) return -1;
      return a.distanceKm - b.distanceKm || a.match.startTime.localeCompare(b.match.startTime);
    });
    return ranked;
  };
  if (favoriteSlugs.size === 0) return rank(matches);
  const favorites = matches.filter((m) => favoriteSlugs.has(m.club.slug));
  const rest = matches.filter((m) => !favoriteSlugs.has(m.club.slug));
  return [...rank(favorites), ...rank(rest)];
}

/** Libellé de distance : mètres sous 1 km, kilomètres arrondis au-delà. */
export function distanceLabel(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${Math.round(km)} km`;
}

// ── Filtres Clubs (mode contrôlé de /decouvrir seulement) ─────────────────────

/** Clé localStorage des filtres Clubs de /decouvrir — mode contrôlé seulement, la vitrine
 *  anonyme (`ClubDirectory` en mode autonome) ne mémorise rien. */
export const DISCOVER_CLUBS_FILTERS_KEY = 'palova:discover-clubs-filters';

export interface StoredClubsFilters { q: string; sport: string }

export function clubsStateToStored(s: { q: string; sport: string }): StoredClubsFilters {
  return { q: s.q, sport: s.sport };
}

/** Réhydrate un état depuis le stockage — tolérant à toute entrée corrompue. */
export function storedToClubsFilters(raw: unknown): StoredClubsFilters {
  const s: StoredClubsFilters = { q: '', sport: '' };
  if (!raw || typeof raw !== 'object') return s;
  const o = raw as Record<string, unknown>;
  if (typeof o.q === 'string') s.q = o.q;
  if (typeof o.sport === 'string') s.sport = o.sport;
  return s;
}

// ── Filtre « Mes clubs » (mémorisé d'une session à l'autre) ───────────────────

/** Clé localStorage du toggle « Mes clubs » de /decouvrir. */
export const DISCOVER_MINE_ONLY_KEY = 'palova:discover-mine-only';
