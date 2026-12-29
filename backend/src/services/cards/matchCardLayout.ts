import { shortNamesById } from '../../utils/shortNames';

export interface CardPlayer {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  level: { level: number } | null;
  team: number;
  slot: number;
}

export interface CardSlot {
  team: 1 | 2;
  slot: number;
  /**
   * Rangée VISUELLE dans la moitié (0 = en haut). Égale au slot pour l'équipe 1, INVERSÉE pour
   * l'équipe 2 : face au filet, chaque joueur a sa gauche du côté opposé à celle de son
   * vis-à-vis, donc le joueur de gauche de l'équipe 2 joue dans la diagonale de celui de
   * l'équipe 1. Le `slot` (donc le badge G/D) ne bouge pas — seule la position dessinée.
   * Même règle que `rowOrder` dans `MatchTeams.tsx`, dont cette carte est le port fidèle.
   */
  row: number;
  /** null si le format n'a pas de G/D (padel simple, maxPlayers=2). */
  badgeLabel: 'G' | 'D' | null;
  player: CardPlayer | null;
  shortName: string | null;
  initials: string | null;
}

export interface CardLayout {
  half: number;
  showGD: boolean;
  slots: CardSlot[];
}

const SLOT_LABELS = ['G', 'D'] as const;

/**
 * Découpe le terrain en places (team × slot) et résout ce qui doit s'afficher sur chacune —
 * nom court désambiguïsé, initiales, badge G/D. Séparée de renderCard() (SVG) pour être
 * testable sans décoder un PNG : c'est la partie la plus sujette à erreur (mapping des
 * places, désambiguïsation des noms) ; la géométrie SVG (positions, couleurs) l'est
 * beaucoup moins et reste dans renderCard().
 */
export function buildCardLayout(maxPlayers: number, players: CardPlayer[]): CardLayout {
  const half = Math.max(1, Math.floor(maxPlayers / 2));
  const showGD = half >= 2;
  const names = shortNamesById(players.map((p) => ({ id: p.userId, firstName: p.firstName, lastName: p.lastName })));
  const byPos = new Map(players.map((p) => [`${p.team}:${p.slot}`, p]));

  const slots: CardSlot[] = [];
  for (const team of [1, 2] as const) {
    for (let s = 0; s < half; s++) {
      const player = byPos.get(`${team}:${s}`) ?? null;
      slots.push({
        team, slot: s,
        row: team === 2 ? half - 1 - s : s,
        badgeLabel: showGD ? SLOT_LABELS[s] : null,
        player,
        shortName: player ? names[player.userId] : null,
        initials: player ? `${(player.firstName[0] || '').toUpperCase()}${(player.lastName[0] || '').toUpperCase()}` : null,
      });
    }
  }
  return { half, showGD, slots };
}
