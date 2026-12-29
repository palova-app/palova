/**
 * CE QU'IL FAUT ÉCRIRE pour donner un passé au club de démonstration — pur, sans I/O.
 *
 * Séparé de `populate.ts` pour une raison précise : les règles qui rendent ce décor VISIBLE
 * sont des règles du produit (fenêtre de saisie, quatre participants, partie publique, auteur
 * tiers), et elles sont testables sans base. `populate.ts` ne fait plus qu'exécuter ce plan.
 *
 * ⚠️ Trois familles, trois surfaces :
 *  • PLAYED     → l'historique et les fiches joueur (match CONFIRMED, ratings posés) ;
 *  • TO_RECORD  → « Résultats à saisir » (AUCUN match : c'est son absence qui allume la carte) ;
 *  • TO_CONFIRM → « Résultats à confirmer » (match PENDING saisi par un TIERS).
 */
import { winningTeam, type SetScore } from '../rating/score';

/** Le gérant — il n'est pas dans le vivier des membres, d'où l'index négatif. */
export const OWNER_SLOT = -1;
/** Le joueur vitrine EST le premier membre créé (`males[0]`, donc `membres[0]`). */
export const SHOWCASE_SLOT = 0;

export type HistoryFamily = 'PLAYED' | 'TO_RECORD' | 'TO_CONFIRM';

export interface HistoryEntry {
  family: HistoryFamily;
  /** Nombre de jours DANS LE PASSÉ (positif). 8 ⇒ J−8. */
  daysAgo: number;
  hour: number;
  /** Index dans les terrains de DOUBLE du club (modulo appliqué à l'exécution). */
  courtIndex: number;
  /** Quatre slots distincts : `OWNER_SLOT`, ou un index dans le vivier des membres. */
  players: number[];
  visibility: 'PUBLIC' | 'PRIVATE';
  /** Manches. Vide pour TO_RECORD — c'est justement ce qui reste à saisir. */
  sets: SetScore[];
  /** Équipe gagnante, dérivée des manches. Absent pour TO_RECORD. */
  winner?: 1 | 2;
  /** Position, dans `players`, de qui a saisi le score. TO_CONFIRM seulement. */
  authorIndex?: number;
  /**
   * HEURES dans le futur de la date limite de confirmation. TO_CONFIRM seulement.
   *
   * ⚠️ Des JOURS jusqu'au 2026-08-12 (1 et 2), impossible depuis que la fenêtre de
   * confirmation est de 24 h : un prospect lisait « il vous reste 2 jours » sur un système qui
   * n'en donne qu'un.
   * ⚠️ Doit rester DEVANT nous et sous `CONFIRM_WINDOW_HOURS` : un match PENDING dont
   * l'échéance est passée est validé au premier tick d'`autoValidateDue`, et la carte
   * « Résultats à confirmer » s'éteint toute seule.
   */
  deadlineInHours?: number;
}

/**
 * Scores plausibles, dont des super tie-breaks — tous acceptés par `validateMatchSets`.
 *
 * ⚠️ Il n'y en avait que QUATRE : sur 35 matchs affichés, la fiche joueur montrait deux scores
 * en alternance (« 6 6 / 3 4 » puis « 7 3 10 / 5 6 8 »), ce qui saute aux yeux d'un club qui
 * fait défiler l'historique. Huit suffisent à casser la répétition sans inventer de bizarrerie.
 */
const SCORES: SetScore[][] = [
  [[6, 3], [6, 4]],
  [[6, 2], [4, 6], [10, 7]],
  [[7, 5], [3, 6], [10, 8]],
  [[4, 6], [6, 4], [11, 9]],
  [[6, 4], [7, 6]],
  [[7, 6], [2, 6], [10, 6]],
  [[6, 1], [3, 6], [10, 8]],
  [[6, 0], [6, 2]],
];

/**
 * Quatre joueurs distincts pour une entrée.
 *
 * ⚠️ Le pas de complément est `+1` modulo le noyau, jamais `+7` : avec un noyau de 7 membres,
 * `k * 7 % 7` vaut toujours 0 et la boucle ne trouverait jamais de quatrième joueur.
 */
function playersFor(i: number, core: number, withOwner: boolean, withShowcase: boolean): number[] {
  const picked: number[] = [];
  if (withOwner) picked.push(OWNER_SLOT);
  if (withShowcase) picked.push(SHOWCASE_SLOT);
  let k = 0;
  while (picked.length < 4) {
    const idx = (i * 3 + k) % core;
    if (!picked.includes(idx)) picked.push(idx);
    k++;
  }
  return picked;
}

/**
 * Échange les deux paires deux fois sur cinq — le duo de tête passe alors en équipe 2, donc
 * du côté qui perd. Environ deux tiers de victoires pour un bon joueur : crédible, et ça laisse
 * à la courbe de progression de quoi monter.
 *
 * ⚠️ La période doit être PREMIÈRE avec celles qui décident qui joue (`i % 4` pour le joueur
 * vitrine, `i % 3` pour le gérant). Un premier essai en `i % 3` ne croisait jamais les matchs du
 * gérant, qui restait à 100 % de victoires — le défaut qu'on venait de corriger, déplacé d'un
 * compte à l'autre. Le test de garde vérifie les DEUX comptes.
 */
function echangeLesPaires(players: number[], i: number): number[] {
  return i % 5 < 2 ? [...players.slice(2), ...players.slice(0, 2)] : players;
}

/**
 * Le plan complet du passé d'un club de `poolSize` membres.
 *
 * Déterministe : deux appels rendent le même plan (le décor se rejoue à l'identique).
 */
export function planHistory(poolSize: number): HistoryEntry[] {
  // Un noyau d'actifs — jamais tout le club : 600 places réparties sur 88 membres ne donneraient
  // à personne une fiche fournie, et c'est aussi ce que montre un vrai club.
  const core = Math.max(4, Math.floor(poolSize / 3));
  const entries: HistoryEntry[] = [];

  // --- 150 matchs joués, de J−1 à J−140 ---
  // ⚠️ Descendre à J−1 est SANS danger tant que chaque entrée porte son score : `listToRecord`
  // ne retient que les parties ouvertes passées SANS `Match`. C'est ce qui donne enfin un
  // contenu à la semaine écoulée du planning, celle qu'ouvre le prospect en cliquant « ‹ ».
  // ⚠️ Le pas (139/149 ≈ 0,93 jour) garantit au plus DEUX entrées le même jour, et deux
  // entrées consécutives tombent forcément sur des heures différentes (`i % 6`) : aucune case
  // n'est écrite deux fois. Le test « jamais deux entrées sur le même créneau » le garde.
  for (let i = 0; i < 150; i++) {
    const sets = SCORES[i % SCORES.length];
    entries.push({
      family: 'PLAYED',
      daysAgo: 1 + Math.round((i * 139) / 149),
      hour: [9, 12, 18, 19, 20, 21][i % 6],
      courtIndex: i % 3,
      // Le gérant joue une fois sur trois, le joueur vitrine une fois sur quatre : les deux
      // fiches doivent être fournies, ce sont elles qu'on ouvre pendant la démonstration.
      // ⚠️ Le joueur vitrine était à `i % 2 === 0`, soit 75 matchs sur 140 jours — un match
      // tous les deux jours pendant cinq mois, que personne ne tient. Et compter sa PÉRIODE ne
      // suffit pas : son slot (0) ressort aussi du remplissage de `playersFor`, ce qui ajoute
      // une douzaine de matchs. C'est le test qui compte, pas la période.
      // ⚠️ Deux périodes DIFFÉRENTES (3 et 4) : à la même, les deux comptes joueraient
      // ensemble à chaque fois — deux fiches jumelles, aucun adversaire propre à montrer.
      // ⚠️ Deux fois sur cinq, les deux paires sont ÉCHANGÉES. `playersFor` met toujours le
      // gérant et le joueur vitrine en tête, donc en équipe 1 — et les scores ci-dessus font
      // tous gagner l'équipe 1 : sans cet échange, le joueur qu'on ouvre pendant la
      // démonstration affichait « 97 % de victoires · 32 V – 1 D · record 27 d'affilée », ce
      // qui décrédibilise l'écran et contredit son propre niveau.
      players: echangeLesPaires(playersFor(i, core, i % 3 === 0, i % 4 === 1), i),
      // Un tiers en parties ouvertes : l'historique montre les deux façons de réserver.
      visibility: i % 3 === 0 ? 'PUBLIC' : 'PRIVATE',
      sets,
      winner: winningTeam(sets),
    });
  }

  // --- 3 parties ouvertes passées SANS score : « Résultats à saisir » ---
  // ⚠️ Dans la fenêtre, remplies 4/4, PUBLIC, et `competitive` laissé au défaut (true) :
  // `listToRecord` écarte les amicales.
  [2, 4, 6].forEach((daysAgo, i) => {
    entries.push({
      family: 'TO_RECORD',
      daysAgo,
      hour: [19, 20, 18][i],
      courtIndex: i % 3,
      players: playersFor(100 + i, core, true, true),
      visibility: 'PUBLIC',
      sets: [],
    });
  });

  // --- 2 parties ouvertes passées avec un score SAISI PAR UN TIERS : « à confirmer » ---
  [2, 3].forEach((daysAgo, i) => {
    const sets = SCORES[(i + 1) % SCORES.length];
    entries.push({
      family: 'TO_CONFIRM',
      daysAgo,
      hour: [21, 19][i],
      courtIndex: (i + 1) % 3,
      players: playersFor(200 + i, core, true, true),
      visibility: 'PUBLIC',
      sets,
      winner: winningTeam(sets),
      // ⚠️ Le troisième joueur saisit : nos deux comptes doivent rester en attente, sinon la
      // carte « Résultats à confirmer » est vide pour eux — le contraire du but.
      authorIndex: 2,
      deadlineInHours: (i + 1) * 8,
    });
  });

  return entries;
}

/**
 * Le pas de niveau d'un match donné.
 *
 * ⚠️ Quatre valeurs, pas une seule : à pas constant, la courbe de progression de la fiche joueur
 * est une LIGNE DROITE et chaque match affiche le même « +0,05 » — un vrai Glicko bouge de façon
 * irrégulière. Le choix est déterministe (le décor se rejoue à l'identique), et la moyenne reste
 * assez basse pour que trente matchs ne traversent pas l'échelle.
 */
const LEVEL_STEPS = [0.03, 0.05, 0.07, 0.1];
const stepFor = (index: number, slot: number) =>
  LEVEL_STEPS[Math.abs(index * 3 + slot) % LEVEL_STEPS.length];
/** Plancher de l'échelle : mieux vaut une trajectoire plate au fond de l'historique qu'un
 *  niveau négatif chez le joueur le plus actif du club. */
const LEVEL_FLOOR = 1;

/**
 * La trajectoire de NIVEAU de chaque joueur au fil de son historique — `MatchPlayer.ratingBefore`
 * et `.ratingAfter`, ligne par ligne. Pur, et clé `"<index d'entrée>:<slot>"`.
 *
 * ⚠️ Ce sont des **niveaux affichés** (échelle 2,5 → 7), PAS des ratings Glicko : c'est ce
 * qu'écrit `finalize` (`ratingAfter: displayLevel`), et ce que le classement relit pour son
 * delta 30 jours. Y poser un rating Glicko afficherait « +40 » dans une pastille de niveau.
 *
 * ⚠️ Construite **à rebours** depuis le niveau que porte déjà la fiche du joueur : le dernier
 * match atterrit exactement dessus. En partant de l'autre bout, la trajectoire finirait ailleurs
 * que le niveau affiché — deux chiffres qui se contredisent sur le même écran.
 *
 * ⚠️ Seule la famille PLAYED en reçoit : `finalize` ne pose les niveaux qu'à la CONFIRMATION,
 * et le décor doit dire la même chose (TO_CONFIRM reste PENDING, TO_RECORD n'a pas de match).
 *
 * ⚠️ Aucun Glicko rejoué ici, et ce n'en est pas : c'est une marche à pas fixe, juste assez
 * cohérente pour que « Qui monte » ait quelque chose à trier et qu'une courbe de niveau ait
 * une forme. Le vrai calcul reste `MatchService.finalize` / `replayRatings`.
 */
export function levelTrail(
  plan: HistoryEntry[],
  finalLevel: (slot: number) => number,
): Map<string, { before: number; after: number }> {
  const out = new Map<string, { before: number; after: number }>();
  // ⚠️ Au CENTIÈME, pas au dixième : arrondir un pas de 0,05 à 0,1 près le ramène à zéro, et la
  // trajectoire devient plate — le niveau ne bouge plus d'un seul match. L'écran, lui, arrondit
  // au dixième à l'affichage ; c'est le cumul de plusieurs matchs qui s'y voit.
  const round = (x: number) => Math.round(x * 100) / 100;

  // Slot → ses entrées PLAYED, de la plus ANCIENNE à la plus récente (`daysAgo` décroissant).
  const parSlot = new Map<number, { index: number; won: boolean }[]>();
  plan.forEach((e, index) => {
    if (e.family !== 'PLAYED') return;
    for (const slot of e.players) {
      const won = (e.players.indexOf(slot) < 2 ? 1 : 2) === e.winner;
      const list = parSlot.get(slot) ?? [];
      list.push({ index, won });
      parSlot.set(slot, list);
    }
  });

  for (const [slot, brut] of parSlot) {
    const suite = brut.slice().sort((a, b) => plan[b.index].daysAgo - plan[a.index].daysAgo);
    let after = finalLevel(slot);
    for (let n = suite.length - 1; n >= 0; n--) {
      // ⚠️ Le plancher est une borne DURE : s'il mord, la trajectoire s'aplatit au lieu de
      // passer sous l'échelle. « Monte quand on gagne » ne vaut donc qu'au-dessus de lui — et
      // avec le décor réel (30 matchs au plus, pas de 0,05, niveaux à partir de 2,5) il ne mord
      // jamais, ce qu'un test vérifie pour que l'exception ne devienne pas la règle.
      const pas = stepFor(suite[n].index, slot);
      const before = Math.max(LEVEL_FLOOR, round(after - (suite[n].won ? pas : -pas)));
      out.set(`${suite[n].index}:${slot}`, { before, after: round(after) });
      after = before;
    }
  }
  return out;
}

/**
 * Le slot du `j`-ième compte INVITÉ — un vrai compte (celui qu'on a donné au club démarché),
 * pas un membre fictif. Négatif, comme `OWNER_SLOT`, et sous lui : aucun des deux ne peut
 * tomber dans le vivier des membres.
 */
export const guestSlot = (j: number) => OWNER_SLOT - 1 - j;

/**
 * Glisse `guestCount` comptes invités dans un plan déjà calculé, sans toucher à une seule case.
 *
 * Le compte qu'on donne au club démarché s'ouvrait sur une fiche vide — aucun niveau, aucun
 * match, « Résultats à saisir » éteint — alors que c'est LUI qu'il ouvre en premier. On lui
 * donne une vie sur le même décor : il REMPLACE un membre dans des matchs déjà planifiés, donc
 * le planning, l'occupation et la caisse ne bougent pas d'un créneau.
 *
 * ⚠️ Seules les entrées PLAYED **sans** le gérant ni le joueur vitrine reçoivent un invité : leurs
 * fiches sont réglées au match près par `planHistory` (taux de victoires, période), y toucher
 * les déréglerait. Il en reste une sur deux — et on n'en prend qu'une sur trois (~25 matchs pour un invité seul).
 * ⚠️ Pour « à saisir » et « à confirmer », l'invité prend la place 3 : la 2 est l'AUTEUR du
 * score des entrées TO_CONFIRM, et un score saisi par l'invité ne lui laisserait rien à confirmer.
 * ⚠️ Pur et déterministe, comme le reste du plan : le décor se rejoue à l'identique chaque nuit.
 */
export function withGuests(plan: HistoryEntry[], guestCount: number): HistoryEntry[] {
  if (guestCount <= 0) return plan;
  let eligible = 0;
  let played = 0;
  let toRecord = 0;
  let toConfirm = 0;
  return plan.map((e) => {
    const players = [...e.players];
    if (e.family === 'PLAYED') {
      if (players.includes(OWNER_SLOT) || players.includes(SHOWCASE_SLOT)) return e;
      // ⚠️ Une entrée éligible sur TROIS seulement : toutes, un invité seul jouait 65 matchs en
      // 140 jours — un tous les deux jours, que personne ne tient (même défaut que le joueur
      // vitrine avant le 2026-08-10). Une sur trois lui en laisse ~25.
      if (eligible++ % 3 !== 0) return e;
      // ⚠️ Le côté se décide sur le rang du match DANS LA SUITE DE CET INVITÉ, jamais sur le
      // compteur global : à 4 invités, `played % 2` donnait toujours le même côté au même
      // invité — 100 % de victoires pour les uns, 100 % de défaites pour les autres.
      players[Math.floor(played / guestCount) % 3 === 2 ? 3 : 0] = guestSlot(played % guestCount);
      played++;
    } else if (e.family === 'TO_RECORD') {
      players[3] = guestSlot(toRecord++ % guestCount);
    } else {
      players[3] = guestSlot(toConfirm++ % guestCount);
    }
    return { ...e, players };
  });
}
