/**
 * Types du moteur pur de tableaux TMC (Monrad routé complet).
 * Aucun accès DB ici : le moteur travaille sur des structures en mémoire,
 * le service (tournamentDraw.service.ts) persiste.
 */

/** État d'un slot d'équipe : rang d'équipe (1..N, ordre de composition), exempt, ou vide (attend l'amont). */
export type SlotState = { team: number } | 'BYE' | null;

/** Référence de routage vers un match aval (résolue par clé, pas par FK). */
export interface SlotRef {
  key: string;
  slot: 1 | 2;
}

/** Un match du tableau en mémoire. `key` = `r{round}-p{position}`. */
export interface EngineMatch {
  key: string;
  round: number; // 1..log2(size)
  position: number; // 1..size/2, par tour
  label: string;
  bracketFrom: number; // bande de places disputée par le groupe
  bracketTo: number;
  winnerTo: SlotRef | null;
  loserTo: SlotRef | null;
  winnerRank: number | null; // match terminal seulement
  loserRank: number | null;
  slots: [SlotState, SlotState];
  /** Résultat humain (saisi) — un walkover a `winner` sans `sets` ni `forfeitTeam`. */
  sets: number[][] | null;
  winner: 1 | 2 | null;
  forfeitTeam: 1 | 2 | null;
}

/** Équipe candidate à la composition (projection d'une inscription). */
export interface TeamInput {
  regId: string;
  seedWeight: number | null;
  avgRating: number;
  createdAt: Date;
}

export type DrawMode = 'SEEDED' | 'RANDOM';

/** Générateur pseudo-aléatoire injectable (tests déterministes). */
export type Rng = () => number;

/** Résultat de la composition du tour 1. */
export interface Composition {
  size: number;
  byeCount: number;
  seedCount: number;
  /** `slots[i]` = rang d'équipe (1..N, dans l'ordre de `seedTeams`) ou 'BYE', pour le slot i du tour 1. */
  slots: (number | 'BYE')[];
}
