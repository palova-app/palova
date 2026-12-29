import { isVisibility, type Visibility } from './detailsVisibility';
import { isScoreFormat, type ScoreFormatKey } from './scoreFormat';
import { isTournamentPalette, type TournamentPaletteKey } from './tournamentPalette';
import type { DrawMode } from './types';

/**
 * **Les réglages par défaut du juge-arbitre** (2026-09-29) — ce qu'il remet à l'identique à
 * chaque tournoi, choisi une fois dans son espace (`/me/refereeing`).
 *
 * ⚠️ **Recopiés, jamais relus au rendu.** Ils sont posés sur le tournoi au moment où le J/A y
 * est désigné (création ou plus tard) : changer son défaut ne doit pas rouvrir ni refermer en
 * silence un tournoi déjà réglé. Seules exceptions, le mode de tirage et le nombre de têtes de
 * série, qui ne sont pas stockés sur le tournoi avant le tirage : ils PRÉ-SÉLECTIONNENT le choix
 * du cockpit, qui reste au J/A.
 * ⚠️ **Jamais par-dessus un choix fait** : on ne remplit que ce que personne n'a tranché
 * (colonne nulle, ou clé absente de la saisie à la création).
 * ⚠️ **Module PUR, point de passage UNIQUE** de la forme du JSON : une clé illisible est
 * ignorée, jamais propagée — la colonne est un `Json`, la base n'y garantit rien.
 */
export interface RefereeDefaults {
  pairsVisibility?: Visibility;
  drawVisibility?: Visibility;
  /** Les joueurs voient les classements et les poids de paire. */
  showRankPoints?: boolean;
  scoreFormat?: ScoreFormatKey;
  drawMode?: DrawMode;
  /** Têtes de série protégées ; `null` = la règle fédérale. */
  seedCount?: number | null;
  palette?: TournamentPaletteKey;
  /** Ouvrir le groupe de discussion à la clôture. */
  groupChat?: boolean;
  /** Le groupe est un fil d'annonces : seul le J/A écrit. */
  groupChatAnnounceOnly?: boolean;
}

/** Nombres de têtes de série proposables (puissances de 2 — cf. `seedChoices`). */
export const SEED_COUNT_CHOICES = [2, 4, 8, 16] as const;

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/** Lit le JSON stocké (ou une saisie) : ne garde que les clés valides. */
export function normalizeRefereeDefaults(raw: unknown): RefereeDefaults {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: RefereeDefaults = {};
  if (isVisibility(r.pairsVisibility)) out.pairsVisibility = r.pairsVisibility;
  if (isVisibility(r.drawVisibility)) out.drawVisibility = r.drawVisibility;
  if (isBool(r.showRankPoints)) out.showRankPoints = r.showRankPoints;
  if (isScoreFormat(r.scoreFormat)) out.scoreFormat = r.scoreFormat;
  if (r.drawMode === 'SEEDED' || r.drawMode === 'RANDOM') out.drawMode = r.drawMode;
  if (r.seedCount === null || (SEED_COUNT_CHOICES as readonly unknown[]).includes(r.seedCount)) out.seedCount = r.seedCount as number | null;
  if (isTournamentPalette(r.palette)) out.palette = r.palette;
  if (isBool(r.groupChat)) out.groupChat = r.groupChat;
  if (isBool(r.groupChatAnnounceOnly)) out.groupChatAnnounceOnly = r.groupChatAnnounceOnly;
  return out;
}

/**
 * Valide un PATCH : toute clé présente doit être lisible (sinon `VALIDATION_ERROR` — un réglage
 * qu'on croit posé et qui ne l'est pas est pire qu'un refus), puis fusion avec l'existant.
 */
export function mergeRefereeDefaults(current: unknown, patch: Record<string, unknown>): RefereeDefaults {
  const clean = normalizeRefereeDefaults(patch);
  for (const k of Object.keys(patch)) {
    if (!(k in clean)) throw new Error('VALIDATION_ERROR');
  }
  return { ...normalizeRefereeDefaults(current), ...clean };
}

/** Ce que le tournoi porte déjà — `null` = personne n'a tranché. */
export interface TournamentChoices {
  pairsVisibility: string | null;
  drawVisibility: string | null;
  palette: string | null;
  showRankPoints: boolean | null;
  groupChatAnnounceOnly: boolean | null;
}

/**
 * Les champs à écrire sur un tournoi où ce J/A est désigné : ceux que le J/A a réglés ET que le
 * tournoi n'a pas encore. `explicit` = les clés que la SAISIE porte déjà (création) : le format
 * de score et le groupe de discussion n'ont pas de « null » en base, c'est leur présence dans
 * la saisie qui dit que quelqu'un a tranché.
 */
export function defaultsToApply(
  d: RefereeDefaults,
  current: TournamentChoices | 'creating',
  explicit: ReadonlySet<string> = new Set(),
): Record<string, unknown> {
  const creating = current === 'creating';
  const now: TournamentChoices = creating
    ? { pairsVisibility: null, drawVisibility: null, palette: null, showRankPoints: null, groupChatAnnounceOnly: null }
    : current;
  const data: Record<string, unknown> = {};
  const nullable = ['pairsVisibility', 'drawVisibility', 'palette', 'showRankPoints', 'groupChatAnnounceOnly'] as const;
  for (const k of nullable) {
    if (d[k] !== undefined && now[k] == null && !explicit.has(k)) data[k] = d[k];
  }
  // Pas de null en base pour ces deux-là : ils ne se remplissent qu'à la CRÉATION, et seulement
  // si la saisie ne les porte pas. Plus tard, rien ne distingue « choisi » de « laissé par défaut ».
  if (creating) {
    if (d.scoreFormat !== undefined && !explicit.has('scoreFormat')) data.scoreFormat = d.scoreFormat;
    if (d.groupChat !== undefined && !explicit.has('groupChatEnabled')) data.groupChatEnabled = d.groupChat;
  }
  return data;
}
