// Catalogue de créneaux du sélecteur d'heure `TimeField` — 06:00→23:45 par pas de 15 min
// (72 entrées) par défaut. `buildTimeOptions` insère la valeur courante hors catalogue en
// tête, en ligne propre : aucune heure légitime (23:59 sur une limite d'inscription) n'est
// interdite. Réutilise toMinutes/fromMinutes (lib/admin/planningTime.ts) — pas de second parseur.
import { toMinutes, fromMinutes } from '../admin/planningTime';

export const DEFAULT_TIME_MIN = '06:00';
export const DEFAULT_TIME_MAX = '23:45';
export const DEFAULT_TIME_STEP = 15;

export function timeCatalog(
  min: string = DEFAULT_TIME_MIN,
  max: string = DEFAULT_TIME_MAX,
  step: number = DEFAULT_TIME_STEP,
): string[] {
  const out: string[] = [];
  const maxMin = toMinutes(max);
  for (let m = toMinutes(min); m <= maxMin; m += step) out.push(fromMinutes(m));
  return out;
}

export interface TimeOption {
  time: string;
  /** Hors catalogue : valeur courante non alignée sur le pas (ex. 09:07, 23:59). */
  extra: boolean;
}

export function buildTimeOptions(catalog: string[], value: string): TimeOption[] {
  if (!value || catalog.includes(value)) return catalog.map((time) => ({ time, extra: false }));
  return [{ time: value, extra: true }, ...catalog.map((time) => ({ time, extra: false }))];
}
