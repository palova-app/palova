/**
 * LE PASSÉ LONG du club de démonstration — pur, sans I/O.
 *
 * Le décor ne remontait qu'à J−140 (les matchs) et J−7 (la grille). Les statistiques du
 * back-office, elles, regardent bien plus loin, et s'ouvraient à moitié vides :
 *  • le chiffre d'affaires sur 12 mois n'avait que 5 barres, et le repère « même mois l'an
 *    dernier » de la Comptabilité n'existait pas (il lui faut 13 mois) ;
 *  • « Qui suis-je en train de perdre ? » ne nommait personne : un club dont la première
 *    réservation a moins de 210 jours est déclaré trop jeune pour ça (`churn.ts`), et aucun
 *    membre fictif n'avait jamais cessé de venir ;
 *  • la carte d'occupation des 8 dernières semaines n'avait qu'un match par jour avant J−7.
 *
 * Ce plan pose donc des réservations ordinaires (payées, sans score) de J−400 à J−8, de plus en
 * plus denses à mesure qu'on approche d'aujourd'hui — un club qui grandit —, quelques
 * annulations, et une poignée d'habitués qui ont cessé de venir.
 *
 * ⚠️ S'arrête à J−8 : la semaine écoulée appartient à la grille (`planOccupancy`), qui la remplit
 * déjà. Les cases prises par l'historique des matchs sont évitées à l'écriture (`chevauche`).
 * ⚠️ Déterministe (aucun `Math.random`) : le décor se rejoue à l'identique chaque nuit.
 */
import { planOccupancy, type OccupiedSlot } from './occupancyPlan';

/** Le plus ancien jour posé. 400 et pas 365 : la Comptabilité compare au même mois l'an dernier. */
export const BACKFILL_FROM_DAYS = 400;
/** Le plus récent — la veille du premier jour de la grille. */
export const BACKFILL_TO_DAYS = 8;

/**
 * Combien de jours sans venir pour chacun des habitués qui décrochent. Tous entre 30 et 120 :
 * c'est la fenêtre où `churn.ts` nomme un « habitué silencieux » (en deçà il est simplement
 * entre deux visites, au-delà il est compté perdu sans être nommé).
 */
export const LAPSED_STOP_DAYS = [34, 46, 58, 72, 90, 108];

export interface BackfillOptions {
  courts: number;
  openHour: number;
  closeHour: number;
  durationMin: number;
  /** Jour de semaine d'AUJOURD'HUI, convention Luxon (1 = lundi … 7 = dimanche). */
  todayWeekday: number;
  /** Taille du vivier des membres fictifs. */
  poolSize: number;
}

export interface BackfillSlot extends OccupiedSlot {
  /** Jours dans le passé (positif), recopie lisible de `day`. */
  daysAgo: number;
  status: 'CONFIRMED' | 'CANCELLED';
  /** Index du titulaire dans le vivier des membres. */
  holder: number;
  /** Autres joueurs posés sur le terrain (index dans le vivier), 0 ou 3. */
  partners: number[];
}

/** Même mélange entier que `occupancyPlan`, avec un sel : deux tirages indépendants. */
function hash(a: number, b: number, c: number, salt: number): number {
  let x = (a + 1) * 73856093 ^ (b + 1) * 19349663 ^ (c + 1) * 83492791 ^ (salt + 1) * 2654435761;
  x = Math.imul(x ^ (x >>> 15), 2246822519);
  x = Math.imul(x ^ (x >>> 13), 3266489917);
  return ((x ^ (x >>> 16)) >>> 0) % 100;
}

/**
 * Les habitués qui décrochent : des index du vivier, pris APRÈS le noyau d'actifs de
 * `planHistory` (le premier tiers) — sinon l'historique des matchs les ferait revenir jouer la
 * semaine dernière et ils ne décrocheraient jamais.
 */
export function lapsedMembers(poolSize: number): number[] {
  const core = Math.max(4, Math.floor(poolSize / 3));
  const out: number[] = [];
  for (let j = 0; j < LAPSED_STOP_DAYS.length; j++) {
    const idx = core + 2 + j * 3;
    if (idx < poolSize) out.push(idx);
  }
  return out;
}

/**
 * Depuis combien de jours le membre `index` est adhérent : étalé sur tout le passé posé, les
 * trois derniers arrivés dans le mois (la tuile « nouveaux ce mois-ci »).
 */
export function memberSinceDaysAgo(index: number, poolSize: number): number {
  const fromEnd = poolSize - 1 - index;
  if (fromEnd < 3) return [4, 11, 19][fromEnd];
  return Math.max(25, BACKFILL_FROM_DAYS + 20 - Math.round((index * (BACKFILL_FROM_DAYS - 25)) / poolSize));
}

export function planBackfill(o: BackfillOptions): BackfillSlot[] {
  const days = BACKFILL_FROM_DAYS - BACKFILL_TO_DAYS + 1;
  const startWeekday = ((((o.todayWeekday - 1 - BACKFILL_FROM_DAYS) % 7) + 7) % 7) + 1;
  const lapsed = lapsedMembers(o.poolSize);
  const regulars: number[] = [];
  for (let i = 0; i < o.poolSize; i++) if (!lapsed.includes(i)) regulars.push(i);
  if (regulars.length < 4) return [];

  const out: BackfillSlot[] = [];
  for (const s of planOccupancy({ ...o, days, startWeekday })) {
    const daysAgo = BACKFILL_FROM_DAYS - s.day;
    // Un club qui grandit : 40 % de la grille d'aujourd'hui il y a treize mois, 95 % la veille.
    const keep = 40 + Math.round(55 * (1 - (daysAgo - BACKFILL_TO_DAYS) / (days - 1)));
    if (hash(s.day, s.minutes, s.courtIndex, 1) >= keep) continue;

    const holder = regulars[hash(s.day, s.minutes, s.courtIndex, 2) * 7919 % regulars.length];
    const partners: number[] = [];
    if (hash(s.day, s.minutes, s.courtIndex, 4) < 35) {
      for (let k = 1; partners.length < 3; k++) {
        const p = regulars[(regulars.indexOf(holder) + k * 5) % regulars.length];
        if (p !== undefined && p !== holder && !partners.includes(p)) partners.push(p);
        if (k > regulars.length * 5) break;
      }
      if (partners.length < 3) partners.length = 0;
    }
    out.push({
      ...s,
      daysAgo,
      status: hash(s.day, s.minutes, s.courtIndex, 5) < 5 ? 'CANCELLED' : 'CONFIRMED',
      holder,
      partners,
    });
  }

  // Les habitués qui décrochent : un soir tous les six jours, jusqu'à la veille de leur arrêt.
  // ⚠️ Posés à JOUR FIXE et non tirés au sort : tiré, le dernier passage tombait parfois à 121
  // jours — hors de la fenêtre où `churn.ts` les nomme, donc un habitué invisible.
  const parJour = new Map<number, BackfillSlot[]>();
  for (const s of out) {
    const list = parJour.get(s.daysAgo) ?? [];
    list.push(s);
    parJour.set(s.daysAgo, list);
  }
  const pris = new Set<BackfillSlot>();
  lapsed.forEach((m, j) => {
    for (let d = LAPSED_STOP_DAYS[j] + 1 + j; d <= BACKFILL_FROM_DAYS; d += 6) {
      const soir = (parJour.get(d) ?? [])
        .filter((s) => !pris.has(s) && s.status === 'CONFIRMED')
        .sort((a, b) => b.minutes - a.minutes)[0];
      if (!soir) continue;
      soir.holder = m;
      soir.partners = [];
      pris.add(soir);
    }
  });
  return out;
}
