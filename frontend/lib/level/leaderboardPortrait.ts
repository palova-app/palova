import type { PlayPattern } from '../api';

// Le portrait d'un joueur : une phrase de trajectoire, et des traits de caractère.
//
// Module PUR — aucune horloge (`now` vient de l'appelant, comme `lastPlayedLabel` et
// `isActive` dans `leaderboard.ts`), aucun appel réseau. C'est ce qui le rend testable, et ce
// qui évite un écart d'hydratation : les écrans qui le consomment posent déjà leur horloge en
// effet, jamais au rendu.
//
// ⚠️ **Il ne produit AUCUN chiffre de jeu, et c'est délibéré** (resserré le 2026-09-02). Il a
// d'abord rendu quatre phrases de plus — pourcentage de victoires, série, habitudes de jeu,
// partenaire favori, dernier match. Sur son unique écran (« Mon profil › Niveau ») chacune
// répétait une carte située quelques centimètres plus bas : `PlayerStatsBilan` pour le
// pourcentage, la série et les habitudes, `PlayerPeers` pour le partenaire, l'historique pour
// le dernier match. Même défaut que le « 4,9 Confirmé » qui s'affichait deux fois à 40 px
// d'écart sur le classement. Elles ont donc été supprimées, pas seulement démontées : une
// fonction qui produit du texte que personne ne lit finit par mentir sans que ça se voie.
//
// ⚠️ Ne restent que les deux choses qu'aucune autre carte ne dit : la TRAJECTOIRE du niveau,
// et des QUALIFICATIFS (« Fidèle à son partenaire ») qui ne sont pas des mesures. Toute
// tentative de remettre un pourcentage ici doit d'abord dire quelle carte on retire.

export interface PortraitPeer { firstName: string; lastName: string; played: number }

export interface PortraitInput {
  /** Rang au classement du club. ⚠️ **Optionnels tous les deux** : sur « Mon profil › Niveau »
   *  le portrait n'a pas de rang sous la main (il est club-scopé, et la carte « Ma place » plus
   *  bas le porte déjà). Sans eux, les puces de rang ne sortent tout simplement pas. */
  rank?: number;
  total?: number;
  /** ⚠️ Trois états : `undefined` = la source ne le dit pas, `null` = n'a pas joué du mois,
   *  `0` = a joué sans bouger. Les confondre ferait passer un absent pour un stable. */
  delta30d?: number | null;
  /** `null` = rien depuis 90 jours (le serveur ne remonte pas plus loin) — c'est une
   *  information, pas une absence de données. */
  lastPlayedAt?: string | null;
  favouritePartner?: PortraitPeer | null;
  playPattern?: PlayPattern | null;
  /** Total de matchs — sert le seuil de fidélité, jamais l'affichage. */
  totalPlayed?: number;
}

export interface Portrait {
  /** La trajectoire du niveau, ou `null` s'il n'y a rien à en dire. */
  lead: string | null;
  /** Traits de caractère, 3 au maximum, par ordre de priorité. */
  tags: string[];
}

/** En deçà, le niveau n'a pas bougé : un dixième est du bruit de mesure, pas une progression. */
const MOVE = 0.15;
/** Moins de cinq matchs ensemble, c'est une coïncidence, pas une habitude. */
const LOYAL_MIN_PLAYED = 5;
const LOYAL_SHARE = 0.4;
const ACTIVE_DAYS = 14;
const DORMANT_DAYS = 60;
/** Au-delà, la rangée se replie sur mobile et la hiérarchie des traits disparaît. */
const MAX_TAGS = 3;

/** « +0,4 » / « −0,3 » — virgule décimale et vrai signe moins, pas le trait d'union. */
function signed(d: number): string {
  const body = Math.abs(d).toFixed(1).replace('.', ',');
  return d >= 0 ? `+${body}` : `−${body}`;
}

export function buildPortrait(input: PortraitInput, now: number): Portrait | null {
  const tags: string[] = [];
  const push = (t: string) => { if (tags.length < MAX_TAGS) tags.push(t); };

  const d = input.delta30d;
  const rising = d != null && d >= MOVE;
  const falling = d != null && d <= -MOVE;

  let lead: string | null = null;
  if (rising) lead = `En progression : ${signed(d as number)} de niveau ce mois-ci.`;
  else if (falling) lead = `En repli : ${signed(d as number)} de niveau ce mois-ci.`;
  else if (d != null) lead = 'Niveau stable ce mois-ci.';

  // ⚠️ Deux conditions pour la fidélité, et le SEUIL COMPTE : « fidèle » après 2 matchs sur 40
  // serait un verdict sans fondement.
  const partner = input.favouritePartner ?? null;
  const totalPlayed = input.totalPlayed ?? 0;
  const loyal = !!partner
    && partner.played >= LOYAL_MIN_PLAYED
    && totalPlayed > 0
    && partner.played / totalPlayed >= LOYAL_SHARE;

  // ⚠️ Rang absent (page de profil) ⇒ aucune puce de rang, jamais un repli inventé.
  const { rank, total } = input;
  if (rank != null) {
    if (rank === 1) push('En tête du club');
    else if (rank <= 3) push('Sur le podium');
    else if (total != null && total > 0 && rank <= Math.ceil(total / 4)) push('Haut de tableau');
  }

  if (rising) push('En progression');
  else if (falling) push('En repli');

  if (loyal) push('Fidèle à son partenaire');

  const days = input.lastPlayedAt ? Math.floor((now - Date.parse(input.lastPlayedAt)) / 86400e3) : null;
  if (days != null && days <= ACTIVE_DAYS) push('Très actif');
  else if (input.lastPlayedAt === null || (days != null && days > DORMANT_DAYS)) push('Peu actif en ce moment');

  if (input.playPattern?.slot === 'EVENING') push('Joueur du soir');

  // ⚠️ `null` seulement quand il n'y a **rien** — pas « pas grand-chose ». Le seuil a été
  // « moins de deux traits » tant que le portrait était une carte à lui : il annulait alors des
  // portraits légitimes (un joueur simplement « Très actif » qui n'a pas bougé du mois). La
  // tuile hôte porte déjà le chiffre, la mascotte et la vanne : le portrait n'est qu'un ajout,
  // et un seul trait vrai vaut mieux que rien.
  if (!lead && tags.length === 0) return null;
  return { lead, tags };
}
