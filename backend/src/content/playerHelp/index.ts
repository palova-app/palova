import { HELP_CATEGORIES, PlayerHelpContext, PlayerHelpEntry, ResolvedHelpEntry } from './types';
import { RESERVER } from './reserver';
import { ANNULER } from './annuler';
import { PAYER } from './payer';
import { PARTIES } from './parties';
import { EVENEMENTS } from './evenements';
import { COURS } from './cours';
import { NIVEAU } from './niveau';
import { COMMUNAUTE } from './communaute';
import { COMPTE } from './compte';
import { VENIR } from './venir';

export { HELP_CATEGORIES };
export type { PlayerHelpContext, PlayerHelpEntry, ResolvedHelpEntry };

/**
 * Toutes les entrées, dans l'ordre des rubriques déclaré par HELP_CATEGORIES.
 * ⚠️ Cet ordre de concaténation DOIT suivre exactement l'ordre de HELP_CATEGORIES —
 * sinon la garde « rubriques dans l'ordre déclaré » du test d'intégrité casse.
 */
export const PLAYER_HELP: PlayerHelpEntry[] = [
  ...RESERVER, ...ANNULER, ...PAYER, ...PARTIES, ...EVENEMENTS, ...COURS, ...NIVEAU, ...COMMUNAUTE, ...COMPTE, ...VENIR,
];

/**
 * Entrées applicables à CE club, résolues (questions et réponses interpolées).
 * ⚠️ Les conditions lisent le contexte déjà chargé — jamais d'I/O ici.
 */
export function buildPlayerHelp(ctx: PlayerHelpContext): ResolvedHelpEntry[] {
  return PLAYER_HELP
    .filter((e) => (e.clubAnswered ? ctx.clubAnswered.has(e.id) : true))
    .filter((e) => (e.when ? e.when(ctx) : true))
    .map((e) => ({ id: e.id, category: e.category, question: e.question(ctx), answer: e.answer(ctx) }));
}
