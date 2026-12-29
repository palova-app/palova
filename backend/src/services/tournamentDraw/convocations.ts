import { DateTime } from 'luxon';
import type { ScoreFormatFamily } from './scoreFormat';

/**
 * **Les heures de convocation d'un tournoi** — module PUR, aucun accès base.
 *
 * Une convocation = l'heure du PREMIER match d'une paire. On ne prédit rien au-delà : les tours
 * suivants dépendent de la durée réelle des matchs, et une heure fausse est pire que pas d'heure.
 */

/** On demande aux joueurs d'arriver un peu avant leur match. */
export const ARRIVAL_MARGIN_MIN = 10;

/** Durée proposée selon le format. Un ORDRE DE GRANDEUR que le J/A corrige, pas une règle FFT. */
export const DEFAULT_MATCH_MINUTES: Record<ScoreFormatFamily, number> = {
  A: 90, B: 75, C: 50, D: 45, E: 15, F: 20,
};

export interface PlanMatch {
  id: string;
  round: number;
  position: number;
  teamARegistrationId: string | null;
  teamBRegistrationId: string | null;
  teamABye: boolean;
  teamBBye: boolean;
  winnerToMatchId: string | null;
}

export interface PlanInput {
  regIds: string[];
  /** Vide = pas encore de tirage. */
  matches: PlanMatch[];
  start: Date;
  matchMinutes: number;
  courts: number;
}

/**
 * Heure du premier match de chaque paire.
 *
 * - Les matchs du premier tour se jouent par vagues de `courts`, dans l'ordre du tableau.
 * - Une paire EXEMPTÉE entre au deuxième tour, donc après toutes les vagues du premier.
 * - Sans tirage, ou pour une paire absente du tableau, on ne sait pas qui passe en premier :
 *   tout le monde est convoqué au début.
 */
export function planConvocations({ regIds, matches, start, matchMinutes, courts }: PlanInput): Map<string, Date> {
  const atWave = (wave: number) => new Date(start.getTime() + wave * matchMinutes * 60_000);
  const times = new Map<string, Date>(regIds.map((id) => [id, atWave(0)]));

  const byPosition = (a: PlanMatch, b: PlanMatch) => a.position - b.position;
  const first = matches.filter((m) => m.round === 1).sort(byPosition);
  const played = first.filter((m) => !m.teamABye && !m.teamBBye);
  const set = (regId: string | null, wave: number) => {
    if (regId && times.has(regId)) times.set(regId, atWave(wave));
  };

  played.forEach((m, i) => {
    const wave = Math.floor(i / courts);
    set(m.teamARegistrationId, wave);
    set(m.teamBRegistrationId, wave);
  });

  const exempt = first.filter((m) => m.teamABye !== m.teamBBye);
  const byId = new Map(matches.map((m) => [m.id, m]));
  const entries = [...new Set(exempt.map((m) => m.winnerToMatchId))]
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((m): m is PlanMatch => m !== undefined)
    .sort(byPosition);
  const waveOf = new Map(entries.map((m, i) => [m.id, Math.ceil(played.length / courts) + Math.floor(i / courts)]));
  for (const m of exempt) {
    const wave = m.winnerToMatchId ? waveOf.get(m.winnerToMatchId) : undefined;
    if (wave !== undefined) set(m.teamARegistrationId ?? m.teamBRegistrationId, wave);
  }
  return times;
}

const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** « 2026-12-23T18:00 », heure du CLUB → instant. Le navigateur du J/A peut être ailleurs. */
export function parseClubLocal(value: unknown, timezone: string): Date {
  if (typeof value !== 'string' || !LOCAL_RE.test(value)) throw new Error('VALIDATION_ERROR');
  const d = DateTime.fromISO(value, { zone: timezone });
  if (!d.isValid) throw new Error('VALIDATION_ERROR');
  return d.toJSDate();
}

/** L'inverse : instant → « 2026-12-23T18:00 » à l'heure du club, pour un champ de saisie. */
export function toClubLocal(date: Date, timezone: string): string {
  return DateTime.fromJSDate(date, { zone: timezone }).toFormat("yyyy-MM-dd'T'HH:mm");
}

/** Cette paire a-t-elle une heure que ses joueurs ne connaissent pas encore ? Jamais une paire
 *  qui a annoncé son absence : la convoquer serait lui dire qu'on ne l'a pas lue. */
export function needsSending(r: { convocationAt: Date | null; convocationSentFor: Date | null; participationAnswer?: string | null }): boolean {
  return r.participationAnswer !== 'DECLINED' && r.convocationAt !== null && r.convocationAt.getTime() !== r.convocationSentFor?.getTime();
}
