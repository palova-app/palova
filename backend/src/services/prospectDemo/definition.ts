import { validateWeeklyHoursInput, WeeklyHours } from '../reservation/openingHours';
import { DEMO_SLUG_PREFIX } from './markers';

/**
 * La fiche d'un club prospect : le strict nécessaire pour qu'un gérant reconnaisse SON club
 * en ouvrant le lien qu'on lui envoie.
 *
 * ⚠️ Volontairement limitée à l'identité **et aux horaires**. Recopier ses tarifs
 * d'abonnement ou ses formules réelles a été écarté (décision du 2026-08-09) : un tarif
 * périmé saute aux yeux et détruit la confiance, là où un décor manifestement générique ne
 * prétend rien. Les horaires font exception parce qu'une grille qui ouvre à 8 h quand le club
 * ouvre à 7 h se remarque immédiatement, et que ce sont eux qui dessinent la grille.
 */
export interface ProspectDemoCourt {
  name: string;
  coverage: 'indoor' | 'semi' | 'outdoor';
  price: number;
  offPeakPrice: number;
  /** Terrain de simple (2 joueurs) ou de double (4). Non exposé au formulaire d'un prospect —
   *  le padel se joue à quatre — mais le script d'écosystème en pose un pour le montrer. */
  format?: 'double' | 'single';
}

export interface ProspectDemoDefinition {
  /** Slug PRÉFIXÉ, prêt à l'emploi (`demo-padel-du-lac`). */
  slug: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  /** Hex d'une des 24 teintes du catalogue club, en minuscules. */
  accent: string;
  courts: ProspectDemoCourt[];
  weeklyHours: WeeklyHours;
}

/**
 * Les 24 teintes du catalogue club, recopiées depuis `frontend/lib/theme/clubAccents.ts`.
 *
 * ⚠️ Une recopie, pas un import : le backend n'importe pas de frontend. C'est
 * `__tests__/accentCatalog.test.ts` qui tient les deux alignées — il LIT le fichier frontend
 * et fait échouer la suite dès qu'une teinte diverge (même dispositif que `scoreFormat`).
 */
export const CLUB_ACCENT_HEXES: string[] = [
  '#096aca', '#3489ec', '#64a8ff', '#a1caff',
  '#007a3d', '#009c4f', '#2fbd68', '#5ae088',
  '#816800', '#a48400', '#c7a200', '#efc200',
  '#be3e1e', '#e15e3f', '#ff8162', '#ffb5a3',
  '#a2479c', '#c265bc', '#e384dc', '#ffaaf7',
  '#5c6c7e', '#78899c', '#96a8bb', '#b7c9dd',
];

const COVERAGES = new Set(['indoor', 'semi', 'outdoor']);

/** Nom du club → slug de démonstration préfixé. Lève `VALIDATION_ERROR` si rien n'est utilisable. */
export function demoSlugFor(name: string): string {
  const body = String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!body) throw new Error('VALIDATION_ERROR');
  return `${DEMO_SLUG_PREFIX}${body}`;
}

function positiveNumber(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error('VALIDATION_ERROR');
  return Math.round(n * 100) / 100;
}

function requiredText(v: unknown, max: number): string {
  const s = String(v ?? '').trim();
  if (!s || s.length > max) throw new Error('VALIDATION_ERROR');
  return s;
}

/**
 * Valide une fiche brute venue du formulaire super-admin.
 *
 * Lève `VALIDATION_ERROR` — code en `UPPER_SNAKE_CASE`, que le gestionnaire d'erreurs des
 * routes traduit en 400.
 */
export function validateDefinition(raw: unknown): ProspectDemoDefinition {
  const o = (raw ?? {}) as Record<string, unknown>;

  const name = requiredText(o.name, 80);
  const accent = String(o.accent ?? '').toLowerCase();
  if (!CLUB_ACCENT_HEXES.includes(accent)) throw new Error('VALIDATION_ERROR');

  const rawCourts = Array.isArray(o.courts) ? o.courts : [];
  if (rawCourts.length < 1 || rawCourts.length > 12) throw new Error('VALIDATION_ERROR');
  const courts: ProspectDemoCourt[] = rawCourts.map((c, i) => {
    const court = (c ?? {}) as Record<string, unknown>;
    const coverage = String(court.coverage ?? '');
    if (!COVERAGES.has(coverage)) throw new Error('VALIDATION_ERROR');
    const format = court.format === 'single' ? 'single' : 'double';
    return {
      name: `Terrain ${i + 1}`,
      coverage: coverage as ProspectDemoCourt['coverage'],
      price: positiveNumber(court.price),
      offPeakPrice: positiveNumber(court.offPeakPrice),
      format,
    };
  });

  // ⚠️ `validateWeeklyHoursInput` LÈVE sur une entrée mal formée et rend `null` sur une semaine
  // vide. Les deux sont refusées ici : une semaine vide fermerait les sept jours d'un coup —
  // plus un créneau affiché ni réservable, et rien à l'écran ne l'expliquerait.
  const weeklyHours = validateWeeklyHoursInput(o.weeklyHours);
  if (!weeklyHours) throw new Error('VALIDATION_ERROR');

  return {
    slug: demoSlugFor(name),
    name,
    address: requiredText(o.address, 120),
    city: requiredText(o.city, 80),
    postalCode: requiredText(o.postalCode, 10),
    accent,
    courts,
    weeklyHours,
  };
}
