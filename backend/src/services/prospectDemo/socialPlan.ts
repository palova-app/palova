/**
 * QUI CONNAÎT QUI dans le club de démonstration — pur, sans I/O.
 *
 * Séparé de `populate.ts` pour la même raison que `historyPlan.ts` : ce qui rend ce décor
 * VISIBLE tient à des règles du produit (la carte d'ami compte les matchs partagés, les
 * suggestions écartent le cercle déjà constitué, l'amitié se range en paire triée), et ces
 * règles se vérifient sans base de données — le backend n'en a aucune sous Jest.
 *
 * ⚠️ Le cercle est DÉRIVÉ de l'historique déjà planifié, jamais tiré au sort : un ami avec qui
 * on n'a jamais joué affiche « joué ensemble 0 fois » sur sa propre carte.
 */
import { HistoryEntry, OWNER_SLOT, SHOWCASE_SLOT } from './historyPlan';

export type PlannedStatus = 'ACCEPTED' | 'PENDING';

export interface PlannedFriendship {
  a: number;
  b: number;
  status: PlannedStatus;
  /** Qui a demandé. Sur une demande REÇUE par `a`, c'est `b`. */
  requestedBy: number;
}

export interface PlannedFollow { follower: number; following: number }

export interface SocialPlan {
  friendships: PlannedFriendship[];
  follows: PlannedFollow[];
}

/**
 * Les comptes qu'on ouvre pendant une démonstration — les seuls dont le cercle sera regardé.
 * `/me/friends` ne montre que celui de qui est connecté : en doter d'autres serait du décor
 * que personne ne verra jamais.
 */
export const SOCIAL_ACCOUNTS: readonly number[] = [OWNER_SLOT, SHOWCASE_SLOT];

export const FRIENDS_PER_ACCOUNT = 6;
export const FAVORITES_PER_ACCOUNT = 4;
/**
 * Partenaires laissés HORS du cercle, par compte.
 *
 * ⚠️ `SocialHubService.playerSuggestions` ne propose que les partenaires récents qui ne sont ni
 * amis, ni favoris, ni en demande. Sans cette réserve, remplir la section « Amis » viderait la
 * section « Suggestions » juste en dessous — on aurait déplacé le trou de l'audit, pas bouché.
 */
export const SUGGESTIONS_RESERVE = 2;

/**
 * Les partenaires de `slot`, du plus fréquent au moins fréquent.
 *
 * ⚠️ Famille `PLAYED` seulement : une partie « à saisir » n'a pas de score et une « à confirmer »
 * est encore PENDING. `FriendshipService.listFriends` recalcule « joué ensemble N fois » sur les
 * réservations CONFIRMED — les deux doivent compter la même chose.
 *
 * ⚠️ Départage par numéro de slot à égalité de matchs : sans lui, l'ordre dépendrait de celui
 * d'insertion dans la `Map` et le décor cesserait d'être reproductible.
 */
export function partnersOf(plan: HistoryEntry[], slot: number): number[] {
  const counts = new Map<number, number>();
  for (const e of plan) {
    if (e.family !== 'PLAYED' || !e.players.includes(slot)) continue;
    for (const other of e.players) {
      if (other === slot) continue;
      counts.set(other, (counts.get(other) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((x, y) => (y[1] - x[1]) || (x[0] - y[0]))
    .map(([s]) => s);
}

/**
 * Le cercle social des deux comptes de démonstration.
 *
 * Découpage de la liste des partenaires, par ordre de familiarité : 6 amis, 4 favoris, 1 demande
 * reçue, 1 demande envoyée — et tout ce qui reste part aux suggestions.
 */
export function planSocial(plan: HistoryEntry[]): SocialPlan {
  const acceptees: PlannedFriendship[] = [];
  const attentes: PlannedFriendship[] = [];
  const follows: PlannedFollow[] = [];

  for (const me of SOCIAL_ACCOUNTS) {
    const partners = partnersOf(plan, me);
    // ⚠️ Le budget retire la réserve AVANT tout découpage : c'est ce qui rend « il reste des
    // suggestions » vrai par construction, et non par chance sur l'effectif du moment.
    const budget = Math.max(0, partners.length - SUGGESTIONS_RESERVE);
    const take = (from: number, n: number) => partners.slice(from, Math.min(from + n, budget));

    for (const other of take(0, FRIENDS_PER_ACCOUNT)) {
      acceptees.push({ a: me, b: other, status: 'ACCEPTED', requestedBy: me });
    }
    for (const other of take(FRIENDS_PER_ACCOUNT, FAVORITES_PER_ACCOUNT)) {
      follows.push({ follower: me, following: other });
    }
    const apres = FRIENDS_PER_ACCOUNT + FAVORITES_PER_ACCOUNT;
    // La demande REÇUE d'abord : c'est elle qui allume le bandeau accepter/refuser, le seul
    // geste du hub qu'on puisse montrer en direct.
    for (const other of take(apres, 1)) {
      attentes.push({ a: me, b: other, status: 'PENDING', requestedBy: other });
    }
    for (const other of take(apres + 1, 1)) {
      attentes.push({ a: me, b: other, status: 'PENDING', requestedBy: me });
    }
  }

  // ⚠️ Les ACCEPTED avant les PENDING : le gérant et le joueur vitrine se portent mutuellement
  // en tête de liste, donc leur paire est proposée deux fois. `socialRows` garde la PREMIÈRE —
  // une amitié confirmée, jamais une demande en attente entre deux comptes qui jouent ensemble
  // dix fois dans l'historique.
  return { friendships: [...acceptees, ...attentes], follows };
}

export interface FriendshipRow {
  userAId: string;
  userBId: string;
  status: PlannedStatus;
  requestedById: string;
}
export interface FollowRow { followerId: string; followingId: string }
export interface SocialRows { friendships: FriendshipRow[]; follows: FollowRow[] }

/**
 * Traduit un plan en slots vers les lignes à écrire.
 *
 * Prend `resolve` en paramètre — même motif que `levelTrail(plan, finalLevel)` : c'est ce qui
 * garde la paire canonique, le dédoublonnage et l'exclusion des favoris déjà amis dans un module
 * PUR, donc couverts par des tests. Le backend n'a aucune base sous Jest : ce qui vivrait dans
 * `populate.ts` ne serait vérifié par rien.
 */
export function socialRows(social: SocialPlan, resolve: (slot: number) => string): SocialRows {
  const friendships: FriendshipRow[] = [];
  const paires = new Set<string>();

  for (const f of social.friendships) {
    const x = resolve(f.a);
    const y = resolve(f.b);
    // ⚠️ `resolve` applique un modulo sur le vivier : deux slots distincts peuvent désigner le
    // même compte sur un club minuscule, et Postgres accepterait une amitié avec soi-même.
    if (x === y) continue;
    const userAId = x < y ? x : y;
    const userBId = x < y ? y : x;
    const cle = `${userAId}|${userBId}`;
    // La PREMIÈRE l'emporte, et `planSocial` range les ACCEPTED avant les PENDING.
    if (paires.has(cle)) continue;
    paires.add(cle);
    friendships.push({ userAId, userBId, status: f.status, requestedById: resolve(f.requestedBy) });
  }

  const follows: FollowRow[] = [];
  const vus = new Set<string>();
  for (const f of social.follows) {
    const followerId = resolve(f.follower);
    const followingId = resolve(f.following);
    if (followerId === followingId) continue;
    const a = followerId < followingId ? followerId : followingId;
    const b = followerId < followingId ? followingId : followerId;
    // ⚠️ `dedupFavorites` (FriendsHub.tsx) retire à l'affichage les favoris déjà amis : écrire
    // une telle ligne, c'est écrire une ligne que personne ne verra.
    if (paires.has(`${a}|${b}`)) continue;
    const cle = `${followerId}|${followingId}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    follows.push({ followerId, followingId });
  }

  return { friendships, follows };
}
