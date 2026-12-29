import { DateTime } from 'luxon';
import { WeeklyHours, dayHours, dayBounds } from './openingHours';

/**
 * Un créneau réservable est exactement une case de la grille que le serveur AFFICHE.
 *
 * Module PUR (aucun I/O) — jumeau en ÉCRITURE de `AvailabilityService.buildSlots`, qui
 * produit cette même grille en LECTURE : même origine (les horaires du jour), même pas
 * (`effectiveSlotStep`, jamais recalculé de deux façons), même borne. Les deux doivent
 * rester d'accord : ce qui n'est pas affiché ne doit pas être réservable.
 *
 * `holdSlot` acceptait auparavant n'importe quel couple (startTime, endTime) venu du body,
 * sans jamais le confronter à cette grille. Comme le prix d'un terrain est forfaitaire par
 * réservation quelle que soit sa durée (cf. `Resource.price`), une réservation 8h→20h
 * coûtait le prix d'UN créneau tout en monopolisant le terrain de la journée ; une durée
 * nulle ne chevauchait rien (les tests de conflit sont des inégalités strictes) mais posait
 * quand même le verrou Redis du créneau, qui paraissait libre et refusait tout le monde.
 */

/** Durées effectives d'un sport-de-club : override du club, sinon défaut du sport.
 *  Miroir de `frontend/lib/booking/duration.ts` — le client ne propose que ces durées, le serveur
 *  ne doit accepter qu'elles. */
export function effectiveDurations(
  durationsMin: number[] | undefined | null,
  defaultDurationsMin: number[] | undefined | null,
): number[] {
  const list = (durationsMin && durationsMin.length) ? durationsMin : (defaultDurationsMin ?? [90]);
  return [...list].sort((a, b) => a - b);
}

/**
 * Pas de la grille : tous les combien un créneau peut COMMENCER, depuis l'ouverture.
 *
 * ⚠️ Le défaut n'est PAS `Sport.defaultSlotStepMin` mais la durée elle-même : des créneaux
 * qui s'enchaînent (8h, 9h30, 11h… pour 1h30). `defaultSlotStepMin` vaut 30 sur tout le
 * catalogue — s'en servir de défaut échelonnerait d'un coup les départs de TOUS les clubs,
 * sans que personne l'ait demandé. Un club qui veut des départs plus fins le règle terrain
 * par terrain (`Resource.slotStepMin`) ou sport par sport (`ClubSport.slotStepMin`).
 *
 * ⚠️ Un pas PLUS COURT que la durée fait se CHEVAUCHER les créneaux : réserver 9h00-10h30
 * en condamne trois autres. Deux conséquences, toutes deux déjà traitées — la tenue de
 * place Redis verrouille l'intervalle entier (cf. `holdKeys`), et le client marque tout
 * créneau qui chevauche l'événement SSE (cf. `applySlotEvent`).
 *
 * Un pas plus LONG que la durée est licite : il laisse volontairement des trous.
 */
export function effectiveSlotStep(
  resourceStepMin: number | null | undefined,
  clubSportStepMin: number | null | undefined,
  durationMin: number,
): number {
  const step = resourceStepMin ?? clubSportStepMin;
  if (step == null || !Number.isInteger(step) || step <= 0) return durationMin;
  return step;
}

/** Une case de la grille : exactement ce qu'un joueur peut acheter. */
export interface BookableCell { startTime: Date; endTime: Date }

/**
 * Découpe un intervalle quelconque en cases RÉELLEMENT réservables de la grille.
 *
 * ⚠️ Un intervalle qui redevient libre n'est pas forcément une case : un gestionnaire bloque
 * un terrain 8h→20h pour un événement (`adminCreateReservation` accepte n'importe quel couple
 * d'heures), puis annule. Annoncé tel quel, l'email d'alerte offrait « de 08:00 à 20:00, 25 € » —
 * une offre qui n'existe nulle part, au prix forfaitaire d'UN créneau, avec un lien profond que
 * la grille ne sait pas résoudre. Refuser tout net serait pire : douze heures de terrain
 * redeviennent bel et bien vendables, et personne ne serait prévenu.
 *
 * Même énumération que `buildSlotsForHours` (LECTURE) : origine à l'ouverture, pas de la
 * grille, borne `cursor + durée <= fermeture`. Toute case rendue passe donc `slotGridError`
 * — c'est ce que garde le test « chaque case rendue est acceptée par la grille d'ÉCRITURE ».
 *
 * ⚠️ Durée retenue = la plus LONGUE que le club vende et qui tienne dans l'intervalle. Une
 * réservation ordinaire ressort ainsi à l'identique (le cas de loin le plus fréquent), là où
 * prendre la plus courte réduirait 99 % des alertes en poussière pour réparer le 1 % restant.
 */
export function bookableCellsWithin(p: {
  startTime: Date;
  endTime: Date;
  /** Horaires EFFECTIFS du terrain, déjà résolus club/terrain (cf. resolveWeeklyHours). */
  weeklyHours: WeeklyHours;
  timezone: string;
  allowedDurationsMin: number[];
  resourceStepMin: number | null | undefined;
  clubSportStepMin: number | null | undefined;
}): BookableCell[] {
  const from = p.startTime.getTime();
  const to = p.endTime.getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];

  const spanMin = (to - from) / 60_000;
  const durationMin = [...p.allowedDurationsMin]
    .filter((d) => Number.isInteger(d) && d > 0 && d <= spanMin)
    .sort((a, b) => b - a)[0];
  if (durationMin == null) return [];

  const stepMin = effectiveSlotStep(p.resourceStepMin, p.clubSportStepMin, durationMin);

  let day = DateTime.fromJSDate(p.startTime, { zone: p.timezone }).startOf('day');
  const lastDay = DateTime.fromJSDate(p.endTime, { zone: p.timezone }).startOf('day');
  if (!day.isValid || !lastDay.isValid) return [];

  // Journée par journée : un blocage à cheval sur minuit rencontre DEUX grilles, chacune avec
  // ses propres bornes (et un jour fermé n'en offre aucune).
  const cells: BookableCell[] = [];
  while (day <= lastDay) {
    const bounds = dayBounds(day, dayHours(p.weeklyHours, day.weekday));
    if (bounds) {
      let cursor = bounds.open;
      while (cursor.plus({ minutes: durationMin }) <= bounds.close) {
        const cellStart = cursor.toJSDate();
        const cellEnd = cursor.plus({ minutes: durationMin }).toJSDate();
        // Entièrement DANS l'intervalle libéré : une case qui déborde reste occupée ailleurs.
        if (cellStart.getTime() >= from && cellEnd.getTime() <= to) {
          cells.push({ startTime: cellStart, endTime: cellEnd });
        }
        cursor = cursor.plus({ minutes: stepMin });
      }
    }
    day = day.plus({ days: 1 });
  }
  return cells;
}

export interface SlotCheck {
  startTime: Date;
  endTime: Date;
  /** Horaires EFFECTIFS du terrain, déjà résolus club/terrain (cf. effectiveWeeklyHours). */
  weeklyHours: WeeklyHours;
  /** Fuseau du club (les heures d'ouverture sont murales et locales). */
  timezone: string;
  allowedDurationsMin: number[];
  /** Pas de la grille, déjà résolu par `effectiveSlotStep` — MÊME valeur qu'en lecture. */
  slotStepMin: number;
}

/**
 * Motif de refus d'un créneau, ou `null` s'il correspond bien à une case de la grille.
 *
 * `VALIDATION_ERROR` (400) : la demande est malformée — durée nulle, négative, non entière,
 * ou non proposée par le club pour ce sport. `OUT_OF_HOURS` (409) : la durée est correcte
 * mais le créneau tombe hors des heures d'ouverture, ou à cheval sur la grille.
 */
export function slotGridError(p: SlotCheck): 'VALIDATION_ERROR' | 'OUT_OF_HOURS' | null {
  const start = p.startTime.getTime();
  const end = p.endTime.getTime();
  // `new Date('n importe quoi')` donne NaN : la comparaison de dates l'aurait laissé passer.
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'VALIDATION_ERROR';

  const durationMin = (end - start) / 60_000;
  if (!Number.isInteger(durationMin) || durationMin <= 0) return 'VALIDATION_ERROR';
  if (!p.allowedDurationsMin.includes(durationMin)) return 'VALIDATION_ERROR';

  const local = DateTime.fromJSDate(p.startTime, { zone: p.timezone });
  if (!local.isValid) return 'VALIDATION_ERROR';

  const dayStart = local.startOf('day');
  // Bornes du JOUR concerné, par le MÊME module pur que `buildSlotsForHours` : la grille
  // validée reste donc exactement celle qui est affichée. Ne pas « durcir » ici sans durcir
  // la lecture, sous peine de rendre non réservable un créneau proposé.
  const bounds = dayBounds(dayStart, dayHours(p.weeklyHours, dayStart.weekday));
  if (!bounds) return 'OUT_OF_HOURS'; // jour non déclaré = fermé
  const { open, close } = bounds;

  if (start < open.toMillis() || end > close.toMillis()) return 'OUT_OF_HOURS';

  // Départs échelonnés depuis l'ouverture, du pas de la grille — 90 min au pas de 30 à
  // partir de 8h → 8h, 8h30, 9h… Pas absent = pas égal à la durée, donc créneaux qui
  // s'enchaînent (8h, 9h30, 11h…), le comportement historique.
  const stepMin = p.slotStepMin;
  if (!Number.isInteger(stepMin) || stepMin <= 0) return 'VALIDATION_ERROR';
  const offsetMin = (start - open.toMillis()) / 60_000;
  if (!Number.isInteger(offsetMin) || offsetMin % stepMin !== 0) return 'OUT_OF_HOURS';

  return null;
}
