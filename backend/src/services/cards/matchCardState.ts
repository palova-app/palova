import crypto from 'crypto';

// Version de rendu de la carte OG de partie : à incrémenter quand le VISUEL change,
// pour invalider le cache disque ET les aperçus WhatsApp (le hash — donc l'URL
// og:image et l'URL de partage ?s= — change avec).
// v5 (2026-08-18) : la carte est devenue une AFFICHE (héros « IL RESTE N PLACES », panneau
// horaire, bande des joueurs, lavis d'accent, police Geist). Sans ce bump, toute carte déjà
// rendue garderait l'ancien mini-terrain — le cache disque est indexé sur ce hash.
export const CARD_RENDER_VERSION = 'v5';

// Champs qui influencent le rendu de la carte. Toute évolution du visuel qui consomme
// un nouveau champ doit l'ajouter ici, sinon le cache servirait des cartes périmées.
// ⚠️ `avatarUrl` a été RETIRÉ le 2026-08-05 : la carte n'affiche plus de photo de joueur
// (elle doit être publiable sur un canal public). L'y laisser ferait changer l'URL de la
// carte — donc re-crawler WhatsApp — à chaque changement de photo de profil, pour une
// image strictement identique.
export interface MatchCardState {
  players: Array<{
    userId: string;
    team: number | null;
    slot?: number | null;
    level?: { level: number } | null;
  }>;
  spotsLeft: number;
  targetLevelMin: number | null;
  targetLevelMax: number | null;
  startTime: string; // ISO
  endTime: string; // ISO
  resourceName: string;
  /** Part NOMINALE d'un joueur, telle qu'affichée en pastille depuis le 2026-08-18. Doit être
   *  dans le hash : sans elle, une promo ou un changement de tarif laisserait la carte annoncer
   *  l'ancien prix jusqu'à ce qu'autre chose bouge. Jamais un montant propre à un lecteur. */
  pricePerPlayer: string | null;
  accentColor: string;
  logoUrl: string | null;
  competitive: boolean;
  gender: 'WOMEN' | 'MIXED' | null;
  /** Le club classe-t-il ses joueurs ? Faux → la carte perd sa chip de niveau ET sa chip
   *  Classée/Amicale. Doit rester DANS le hash : c'est le seul champ qui invalide le cache
   *  d'une partie sans fourchette ni niveaux de joueurs, où rien d'autre ne bouge. */
  levelSystemEnabled: boolean;
}

/** Hash court et stable de l'état visuel d'une partie (12 hex). Pur, déterministe. */
export function matchCardStateHash(s: MatchCardState): string {
  const canonical = JSON.stringify({
    v: CARD_RENDER_VERSION,
    players: s.players.map((p) => [p.userId, p.team ?? null, p.slot ?? null, p.level?.level ?? null]),
    spots: s.spotsLeft,
    lvl: [s.targetLevelMin, s.targetLevelMax],
    t: [s.startTime, s.endTime],
    r: s.resourceName,
    price: s.pricePerPlayer ?? null,
    brand: [s.accentColor, s.logoUrl ?? null],
    comp: s.competitive,
    gender: s.gender,
    lvlSys: s.levelSystemEnabled,
  });
  return crypto.createHash('md5').update(canonical).digest('hex').slice(0, 12);
}
