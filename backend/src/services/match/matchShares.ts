/**
 * Répartition du prix d'une réservation entre ses participants — module PUR, aucun import.
 *
 * Deux modèles, choisis par la VISIBILITÉ de la réservation :
 *
 * - `frozen: false` — partage entre les PRÉSENTS. C'était le modèle des réservations privées
 *   jusqu'au 2026-09-28 ; plus aucun chemin de réservation ne l'emploie (encaissé au fil des
 *   arrivées, il faisait payer 20 €, puis 13,33 €, puis 6,67 € sur le même terrain).
 * - `frozen: true` (TOUTES les réservations depuis le 2026-09-28, parties ouvertes comprises) —
 *   part GELÉE sur le nombre de places du terrain.
 *   Un joueur qui rejoint achète une place à un prix annoncé : ce prix ne doit plus bouger
 *   derrière lui, ni quand un autre arrive, ni quand un autre part. L'organisateur absorbe
 *   les places vides — c'est lui qui a réservé le terrain.
 *
 * ⚠️ **Invariant, vérifié par les tests : la somme des parts vaut EXACTEMENT le prix.**
 * Le club est créancier du prix du terrain entier ; la part n'est qu'une clé de répartition
 * qui dit qui paie quoi au comptoir. Un centime non attribué est un centime que personne ne
 * doit et que le club réclame quand même.
 *
 * ⚠️ Le porteur du reste est l'organisateur. À défaut (liste sans organisateur — ne devrait
 * pas exister, une réservation en a toujours un), c'est le premier de la liste : mieux vaut
 * une répartition légèrement arbitraire qu'une somme fausse.
 */
export function splitSharesCents(
  parts: Array<{ isOrganizer: boolean }>,
  priceCents: number,
  opts: { frozen: boolean; capacity: number; whole?: boolean },
): number[] {
  const n = parts.length;
  if (n === 0) return [];
  const carrier = Math.max(0, parts.findIndex((p) => p.isOrganizer));

  // Loué EN ENTIER (simulateur de golf, `Sport.soldWhole`) : l'organisateur doit tout, les
  // joueurs qu'il ajoute ne doivent rien. Même porteur que le reste d'arrondi ci-dessous,
  // même invariant.
  if (opts.whole) return parts.map((_, i) => (i === carrier ? priceCents : 0));

  // En gelé on divise par les PLACES, en partagé par les PRÉSENTS.
  const baseCents = opts.frozen ? nominalShareCents(priceCents, opts.capacity) : nominalShareCents(priceCents, n);
  return parts.map((_, i) => (i === carrier ? priceCents - baseCents * (n - 1) : baseCents));
}

/**
 * Par combien diviser le prix pour obtenir « la part d'une place ».
 *
 * ⚠️ Un sport loué en entier n'a qu'une « place » payante : l'organisateur. Lu par le balayage
 * des abonnements et par l'écran de réservation (miroir `frontend/lib/match/matchShares.ts`) — c'est
 * ce qui fait qu'un abonnement couvre le simulateur ENTIER et non un quart.
 */
export function shareDivisor(soldWhole: boolean, capacity: number): number {
  return soldWhole ? 1 : capacity;
}

/**
 * Ce qu'un joueur peut RÉELLEMENT devoir : sa part, plafonnée à ce qui reste dû sur le terrain.
 *
 * Le club est créancier du prix du terrain, pas de la somme des parts encaissables : si
 * l'organisateur a déjà tout réglé, les arrivants ne doivent rien — sans ce plafond, le club
 * encaissait 70 € pour un terrain à 40 €, et la caisse réclamait 10 € à des joueurs qui ne
 * devaient rien (jusque dans la file « À traiter » du tableau de bord).
 *
 * ⚠️ **Un seul plafond, deux usages** : ce qu'on RÉCLAME en rejoignant une partie
 * (`openMatch.service`) et ce qu'on AFFICHE comme reste dû par joueur
 * (`reservation.service.mapReservation`). Deux formules du même plafond se contrediraient au
 * premier arrondi, et à trois centimètres l'une de l'autre à l'écran.
 *
 * ⚠️ **Ne modifie JAMAIS `share` en base.** Une part de 10 € reste vraie — c'est la quote-part
 * du terrain, ce qu'on lit sur un reçu. Le plafond s'applique au point d'usage, ce qui laisse
 * l'invariant de `splitSharesCents` (somme des parts == prix) intact et intouché.
 *
 * ⚠️ Entrée non finie ⇒ 0, jamais `NaN` : Postgres accepterait un `NaN`, qui se propagerait
 * ensuite dans tous les totaux de la caisse (même famille de piège que `RATING_NOT_FINITE`).
 */
/**
 * Prix d'UNE place — la « part nominale ».
 *
 * ⚠️ **Source UNIQUE de cette division.** Elle est lue par cinq endroits qui doivent tomber sur
 * le même centime : le prix affiché d'une place (`toDTO.pricePerPlayer` et son jumeau de la
 * vitrine nationale), l'assiette d'une couverture par abonnement (`joinOpenMatch`, DTO), ce
 * qu'on réclame à un arrivant, et la répartition elle-même (`splitSharesCents`). Cinq
 * `Math.floor(prix / places)` recopiés finiraient par diverger d'un centime, et un centime
 * d'écart entre le montant affiché et le montant réclamé est un litige au comptoir.
 *
 * ⚠️ `Math.max(1, …)` est un garde-fou contre une capacité absurde : une division par zéro
 * donnerait `Infinity`, donc des parts `NaN` écrites en base.
 *
 * ⚠️ `Math.floor`, jamais `Math.round` : l'arrondi est absorbé par l'organisateur (cf.
 * `splitSharesCents`), qui porte le reste. Arrondir au plus proche ferait dépasser le prix.
 */
export function nominalShareCents(priceCents: number, capacity: number): number {
  if (!Number.isFinite(priceCents) || !Number.isFinite(capacity)) return 0;
  return Math.floor(priceCents / Math.max(1, capacity));
}

export function payableCents(shareCents: number, remainingDueCents: number): number {
  if (!Number.isFinite(shareCents) || !Number.isFinite(remainingDueCents)) return 0;
  return Math.max(0, Math.min(Math.round(shareCents), Math.round(remainingDueCents)));
}
