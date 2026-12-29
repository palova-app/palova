import { planHistory, OWNER_SLOT, SHOWCASE_SLOT } from '../historyPlan';
import {
  partnersOf, planSocial, socialRows,
  FRIENDS_PER_ACCOUNT, FAVORITES_PER_ACCOUNT, SUGGESTIONS_RESERVE, SOCIAL_ACCOUNTS,
} from '../socialPlan';

const PLAN = planHistory(88);
const SOCIAL = planSocial(PLAN);

/**
 * Les relations que CE compte a posées — `planSocial` met toujours le compte en `a`.
 *
 * ⚠️ Distinct de `friendshipsOf` : le gérant et le joueur vitrine se portent mutuellement en
 * tête de liste, donc chacun figure aussi dans la tranche de l'autre. C'est voulu, et c'est
 * `socialRows` qui dédoublonne la paire — compter les deux ici ferait mentir les quotas.
 */
const mineFriendships = (slot: number) => SOCIAL.friendships.filter((f) => f.a === slot);
/** Les relations où figure `slot`, quelle que soit sa place dans la paire — ce que le hub montre. */
const friendshipsOf = (slot: number) => SOCIAL.friendships.filter((f) => f.a === slot || f.b === slot);
const followsOf = (slot: number) => SOCIAL.follows.filter((f) => f.follower === slot);

describe('partnersOf', () => {
  it('classe les partenaires du plus fréquent au moins fréquent', () => {
    const partners = partnersOf(PLAN, SHOWCASE_SLOT);
    const compte = (slot: number) => PLAN.filter(
      (e) => e.family === 'PLAYED' && e.players.includes(SHOWCASE_SLOT) && e.players.includes(slot),
    ).length;
    for (let i = 1; i < partners.length; i++) {
      expect(compte(partners[i - 1])).toBeGreaterThanOrEqual(compte(partners[i]));
    }
  });

  it('ne compte QUE les matchs joués', () => {
    // Une partie « à saisir » n'a pas de score et une « à confirmer » est encore PENDING : ni
    // l'une ni l'autre ne prouve une habitude de jeu, et `listFriends` ne compte, lui, que les
    // réservations CONFIRMED passées. Les deux doivent dire la même chose.
    const parties = partnersOf(PLAN, SHOWCASE_SLOT);
    for (const slot of parties) {
      expect(PLAN.some(
        (e) => e.family === 'PLAYED' && e.players.includes(SHOWCASE_SLOT) && e.players.includes(slot),
      )).toBe(true);
    }
  });

  it('ne se compte jamais soi-même', () => {
    expect(partnersOf(PLAN, OWNER_SLOT)).not.toContain(OWNER_SLOT);
  });

  it('rend une liste vide pour un slot qui n’a jamais joué', () => {
    expect(partnersOf(PLAN, 9999)).toEqual([]);
  });
});

describe('planSocial', () => {
  it('sert les quatre familles au gérant ET au joueur vitrine', () => {
    // ⚠️ Le prospect navigue sans compte : `/me/friends` ne montre que le cercle de qui est
    // connecté. Si une seule des deux adresses portait un cercle, la moitié de la démonstration
    // s'ouvrirait sur une page vide.
    for (const me of SOCIAL_ACCOUNTS) {
      const mine = mineFriendships(me);
      expect(mine.filter((f) => f.status === 'ACCEPTED')).toHaveLength(FRIENDS_PER_ACCOUNT);
      expect(followsOf(me)).toHaveLength(FAVORITES_PER_ACCOUNT);
      expect(mine.some((f) => f.status === 'PENDING' && f.requestedBy !== me)).toBe(true);
      expect(mine.some((f) => f.status === 'PENDING' && f.requestedBy === me)).toBe(true);
    }
  });

  it('ne met dans le cercle que de VRAIS partenaires de jeu', () => {
    // C'est tout l'intérêt de partir de l'historique : la carte d'ami affiche « joué ensemble
    // N fois » (recalculé par `listFriends` sur les réservations passées). Un ami tiré au hasard
    // afficherait 0 et se remarquerait immédiatement.
    for (const me of SOCIAL_ACCOUNTS) {
      const partners = partnersOf(PLAN, me);
      for (const f of friendshipsOf(me)) expect(partners).toContain(f.a === me ? f.b : f.a);
      for (const f of followsOf(me)) expect(partners).toContain(f.following);
    }
  });

  it('laisse des partenaires HORS du cercle, pour « Suggestions »', () => {
    // ⚠️ `SocialHubService.playerSuggestions` ne propose que les partenaires récents qui ne sont
    // ni amis, ni favoris, ni en demande. Tout mettre dans le cercle éteindrait la section d'à
    // côté, sur la même page — on aurait déplacé le trou, pas bouché.
    for (const me of SOCIAL_ACCOUNTS) {
      const dansLeCercle = new Set<number>([
        ...friendshipsOf(me).map((f) => (f.a === me ? f.b : f.a)),
        ...followsOf(me).map((f) => f.following),
      ]);
      const dehors = partnersOf(PLAN, me).filter((s) => !dansLeCercle.has(s));
      expect(dehors.length).toBeGreaterThanOrEqual(SUGGESTIONS_RESERVE);
    }
  });

  it('découpe la liste en tranches DISJOINTES — jamais le même partenaire deux fois', () => {
    // Amis, favoris et demandes sont trois tranches successives de la même liste : un partenaire
    // qui tomberait dans deux d'entre elles apparaîtrait deux fois sur la même page.
    for (const me of SOCIAL_ACCOUNTS) {
      const tous = [
        ...mineFriendships(me).map((f) => f.b),
        ...followsOf(me).map((f) => f.following),
      ];
      expect(new Set(tous).size).toBe(tous.length);
    }
  });

  it('fait venir la demande REÇUE de l’autre, et l’ENVOYÉE de moi', () => {
    for (const me of SOCIAL_ACCOUNTS) {
      const attentes = mineFriendships(me).filter((x) => x.status === 'PENDING');
      expect(attentes.filter((f) => f.requestedBy === f.b)).toHaveLength(1);
      expect(attentes.filter((f) => f.requestedBy === me)).toHaveLength(1);
    }
  });

  it('tient dans un plan minuscule sans rien inventer', () => {
    // Garde-fou : un vivier réduit ne doit produire ni relation avec soi-même, ni cercle qui
    // mangerait la réserve de « Suggestions ».
    const petit = planSocial(planHistory(16));
    for (const f of petit.friendships) expect(f.a).not.toBe(f.b);
    for (const f of petit.follows) expect(f.follower).not.toBe(f.following);
  });

  it('est déterministe (deux appels, même plan)', () => {
    expect(planSocial(PLAN)).toEqual(SOCIAL);
  });
});

describe('socialRows', () => {
  // Des identifiants volontairement DANS LE DÉSORDRE alphabétique par rapport aux slots :
  // un `resolve` croissant laisserait passer une paire écrite à l'envers sans rien signaler.
  const resolve = (slot: number) => (slot === OWNER_SLOT ? 'u-zzz-gerant' : `u-${(900 - slot)}`);
  const ROWS = socialRows(SOCIAL, resolve);

  it('range CHAQUE paire d’amitié dans l’ordre canonique', () => {
    // ⚠️ L'unicité de `Friendship` porte sur la paire triée, et `friendship.service` ne sait
    // interroger qu'elle (`findUnique({ userAId_userBId })`). Une paire écrite à l'envers est
    // invisible du produit tout en occupant la place : le bouton « Ajouter en ami » resterait
    // proposé, et l'ajout tomberait sur la contrainte d'unicité.
    for (const f of ROWS.friendships) expect(f.userAId < f.userBId).toBe(true);
  });

  it('n’écrit jamais deux fois la même paire', () => {
    // Le gérant et le joueur vitrine se portent l'un l'autre en tête de liste : sans
    // dédoublonnage, `createMany` meurt sur la contrainte d'unicité au premier rejeu.
    const cles = ROWS.friendships.map((f) => `${f.userAId}|${f.userBId}`);
    expect(new Set(cles).size).toBe(cles.length);
  });

  it('garde l’AMITIÉ quand la même paire est aussi proposée en attente', () => {
    const paire = [resolve(OWNER_SLOT), resolve(SHOWCASE_SLOT)].sort();
    const ligne = ROWS.friendships.find((f) => f.userAId === paire[0] && f.userBId === paire[1]);
    expect(ligne?.status).toBe('ACCEPTED');
  });

  it('n’écrit aucun favori dont la paire est déjà une amitié', () => {
    // ⚠️ `dedupFavorites` (FriendsHub.tsx) retire côté client les favoris déjà amis : une telle
    // ligne serait écrite en base et invisible à l'écran.
    const amities = new Set(ROWS.friendships.map((f) => `${f.userAId}|${f.userBId}`));
    for (const f of ROWS.follows) {
      const [a, b] = [f.followerId, f.followingId].sort();
      expect(amities.has(`${a}|${b}`)).toBe(false);
    }
  });

  it('garde le SENS du favori — le compte de démo suit, pas l’inverse', () => {
    // Un `Follow` est à sens unique : inversé, le favori apparaîtrait sur la page de l'autre.
    const demo = new Set(SOCIAL_ACCOUNTS.map(resolve));
    for (const f of ROWS.follows) expect(demo.has(f.followerId)).toBe(true);
  });

  it('reporte `requestedById` sur l’un des deux membres de la paire', () => {
    for (const f of ROWS.friendships) {
      expect([f.userAId, f.userBId]).toContain(f.requestedById);
    }
  });

  it('garde une demande REÇUE par le gérant (le bandeau accepter/refuser)', () => {
    const gerant = resolve(OWNER_SLOT);
    expect(ROWS.friendships.some((f) => f.status === 'PENDING'
      && (f.userAId === gerant || f.userBId === gerant)
      && f.requestedById !== gerant)).toBe(true);
  });

  it('écarte une paire dont les deux slots retombent sur le MÊME compte', () => {
    // `resolve` applique un modulo sur le vivier : deux slots distincts peuvent désigner le même
    // compte sur un club minuscule. Une amitié avec soi-même casserait la contrainte de paire.
    const rows = socialRows(SOCIAL, () => 'u-unique');
    expect(rows.friendships).toEqual([]);
    expect(rows.follows).toEqual([]);
  });

  it('conserve toutes les amitiés du plan, sauf les doublons', () => {
    expect(ROWS.friendships.length).toBeLessThanOrEqual(SOCIAL.friendships.length);
    expect(ROWS.friendships.length).toBeGreaterThanOrEqual(
      SOCIAL_ACCOUNTS.length * FRIENDS_PER_ACCOUNT - 1,
    );
  });
});
