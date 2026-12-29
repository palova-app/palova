// Helpers d'interpolation des réponses joueur. Module PUR : aucun import applicatif,
// testable seul (src/content/__tests__/playerHelpFormat.test.ts).
import { OffPeakConfig, QuotaConfig, SportInfo } from './types';

/** « jusqu'à Xh avant le créneau » si délai > 0, sinon « jusqu'au début du créneau ». */
export function cutoffPhrase(hours: number): string {
  return hours > 0 ? `jusqu'à **${hours} h avant** le créneau` : `jusqu'au début du créneau`;
}

/** Heure entière → « 8 h » (jamais « 8:00 », toujours à la française). */
function hourPhrase(h: number): string {
  return `${h} h`;
}

/**
 * Décrit quand les nouveaux créneaux deviennent réservables, selon le mode d'ouverture
 * du club (Club.bookingReleaseMode). ⚠️ Trois modes distincts, jamais deux : traiter
 * WINDOW_SHIFT séparément de DAY_AT_HOUR, sinon la phrase ment pour les clubs qui
 * l'utilisent.
 */
export function releasePhrase(args: {
  mode: 'DAY_AT_HOUR' | 'ROLLING_SLOT' | 'WINDOW_SHIFT';
  publicHour: number; memberHour: number; publicDays: number; memberDays: number;
}): string {
  const sameHour = args.publicHour === args.memberHour;
  if (args.mode === 'ROLLING_SLOT') {
    return `Chaque créneau s'ouvre au fil de l'eau, créneau par créneau, exactement **${args.publicDays} jours** avant son horaire`
      + (sameHour ? '.' : `, ${args.memberDays} jours pour les abonnés du club.`);
  }
  if (args.mode === 'WINDOW_SHIFT') {
    return `Vous pouvez réserver jusqu'à **J+${args.publicDays}**, à ${hourPhrase(args.publicHour)} pile`
      + (sameHour ? '.' : `, ou jusqu'à J+${args.memberDays} pour les abonnés du club.`);
  }
  return `La nouvelle journée s'ouvre à ${hourPhrase(args.publicHour)}`
    + (sameHour ? '.' : ` pour tout le monde, et à ${hourPhrase(args.memberHour)} pour les abonnés du club.`);
}

const QUOTA_MODEL_PHRASE: Record<QuotaConfig['model'], string> = {
  UPCOMING: 'réservations à venir en même temps',
  WEEKLY: 'réservations par semaine',
};

const limitPhrase = (n: number | null): string => (n === null ? 'illimité' : `${n}`);

/** Le vrai quota du club, abonné et non-abonné, au lieu d'une non-réponse générique. */
export function quotaPhrase(quotas: QuotaConfig | null): string {
  if (!quotas) return `Ce club n'impose aucune limite au nombre de réservations.`;
  const unit = QUOTA_MODEL_PHRASE[quotas.model];
  const sub = limitPhrase(quotas.subscriber.peak);
  const non = limitPhrase(quotas.nonSubscriber.peak);
  return `Vous pouvez avoir jusqu'à **${non} ${unit}** (non-abonné) ou **${sub} ${unit}** (abonné) en heures pleines.`;
}

const WEEKDAY_NAMES = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/** Les plages creuses réelles du club, jour par jour — ou l'absence de plages creuses. */
export function offPeakPhrase(offPeak: OffPeakConfig | null): string {
  if (!offPeak || Object.keys(offPeak).length === 0) {
    return `Ce club n'a pas défini d'heures creuses : tous les créneaux sont en heures pleines.`;
  }
  const days = Object.entries(offPeak)
    .map(([weekday, ranges]) => {
      const name = WEEKDAY_NAMES[Number(weekday)] ?? weekday;
      const plages = ranges.map((r) => `${hourPhrase(r.start)}–${hourPhrase(r.end)}`).join(', ');
      return `${name} ${plages}`;
    })
    .join(' ; ');
  return `Les heures creuses de ce club sont : ${days}.`;
}

/** Énumère les sports et leurs durées de créneau proposées par le club. */
export function sportsPhrase(sports: SportInfo[]): string {
  if (sports.length === 0) return `Ce club n'a pas encore publié ses sports.`;
  const parts = sports.map((s) => {
    const durations = s.durations
      .map((d) => (d % 60 === 0 ? `${d / 60} h` : `${d} min`))
      .join(' ou ');
    return `${s.name} (${durations})`;
  });
  return `Vous pouvez réserver : ${parts.join(', ')}.`;
}
