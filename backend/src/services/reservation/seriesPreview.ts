import { DateTime } from 'luxon';
import { seriesOccurrences, type SeriesPlan } from './recurrence';
import { resolveWeeklyHours, dayHours, type WeeklyHours } from './openingHours';
import { findOccupant, toSlotConflict, type OccupantRow, type SlotConflict } from './slotOccupants';

/**
 * L'état d'une date de la série, tel que l'aperçu l'affiche AVANT de créer.
 * - `FREE`    : sera créée.
 * - `TAKEN`   : un créneau vendu occupe déjà la place — la ligne porte qui.
 * - `CLOSED`  : le terrain est fermé ce jour-là (elle sera créée quand même, le club a le droit).
 * - `EXCLUDED`: écartée par une période d'exclusion ou décochée à la main.
 */
export type SeriesDateState = 'FREE' | 'TAKEN' | 'CLOSED' | 'EXCLUDED';

export interface SeriesPreviewRow {
  /** Date LOCALE du club, "YYYY-MM-DD" — c'est la clé que l'écran décoche. */
  date: string;
  startTime: string | null;
  endTime: string | null;
  state: SeriesDateState;
  /** Qui occupe la place, quand `state === 'TAKEN'`. */
  conflict?: SlotConflict;
}

export interface SeriesPreview {
  rows: SeriesPreviewRow[];
  /** Ce qui sera réellement créé si on valide tel quel. */
  willCreate: number;
  taken: number;
  excluded: number;
}

/**
 * Ce que la série VA produire, date par date — sans rien écrire.
 *
 * ⚠️ Il remplace un `alert()` d'après-coup (« 3 ignorée(s) ») qui ne disait ni lesquelles, ni
 * pourquoi, et n'offrait rien à arbitrer. Le club lit, décoche, et seulement ensuite crée.
 *
 * ⚠️ Les occurrences viennent du MÊME moteur que la création (`seriesOccurrences`) : un aperçu
 * qui calculerait ses dates de son côté serait le jumeau divergent de ce qu'on écrit ensuite.
 *
 * ⚠️ Un jour FERMÉ n'est pas un refus — un club pose légitimement un cours un jour de fermeture.
 * C'est un état affiché, pas un filtre.
 *
 * Fonction PURE : les réservations occupantes lui sont passées, elle ne lit aucune base.
 */
export function buildSeriesPreview(input: {
  plan: SeriesPlan;
  resourceId: string;
  occupants: OccupantRow[];
  clubWeekly: WeeklyHours | null;
  resourceWeekly: WeeklyHours | null;
  legacyHours: { openHour: number; closeHour: number };
}): SeriesPreview {
  const { occurrences, excludedDates } = seriesOccurrences(input.plan);
  const tz = input.plan.tz;
  const weekly = resolveWeeklyHours(input.clubWeekly, input.resourceWeekly, input.legacyHours);

  const rows: SeriesPreviewRow[] = occurrences.map((occ) => {
    const start = DateTime.fromJSDate(occ.startUtc, { zone: tz });
    const end = DateTime.fromJSDate(occ.endUtc, { zone: tz });
    const date = start.toISODate()!;
    const clash = findOccupant(input.occupants, input.resourceId, occ.startUtc, occ.endUtc);
    const open = dayHours(weekly, start.weekday);
    const state: SeriesDateState = clash ? 'TAKEN' : (open ? 'FREE' : 'CLOSED');
    return {
      date,
      startTime: start.toFormat('HH:mm'),
      endTime: end.toFormat('HH:mm'),
      state,
      ...(clash ? { conflict: toSlotConflict(clash) } : {}),
    };
  });

  for (const d of excludedDates) {
    rows.push({ date: d, startTime: null, endTime: null, state: 'EXCLUDED' });
  }
  // ⚠️ Tout est remis dans l'ordre du CALENDRIER : les exclues sont produites à part par le
  // moteur, et les laisser en fin de liste ferait lire l'aperçu en deux temps.
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    rows,
    // ⚠️ Un jour fermé COMPTE dans ce qui sera créé : il n'est pas écarté, seulement signalé.
    willCreate: rows.filter((r) => r.state === 'FREE' || r.state === 'CLOSED').length,
    taken: rows.filter((r) => r.state === 'TAKEN').length,
    excluded: rows.filter((r) => r.state === 'EXCLUDED').length,
  };
}
