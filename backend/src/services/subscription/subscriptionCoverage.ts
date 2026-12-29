import { Prisma, SubscriptionBenefit } from '@prisma/client';
import { DateTime } from 'luxon';
import { SubscriptionService } from './subscription.service';
import { coveringWhere } from './subscriptionPeriod';

/** Ce qu'il faut savoir d'un abonnement pour décider d'une couverture (snapshot lu en base,
 *  jamais le plan : un plan retarifé ne doit pas changer un avantage déjà vendu). */
export interface CoverageSub {
  id: string;
  sportKeys: string[];
  offPeakOnly: boolean;
  benefit: SubscriptionBenefit;
  discountPercent: number | null;
  dailyCap: number | null;
  weeklyCap: number | null;
}

/** La PLACE qu'on cherche à couvrir. */
export interface CoverageSlot {
  sportKey: string;
  isOffPeak: boolean;
  /** Assiette = UNE part nominale (prix ÷ capacité du terrain). Un abonnement est un avantage
   *  PERSONNEL : il ne couvre jamais plus d'une place, même sur un terrain joué en solo. */
  nominalShareCents: number;
  startTime: Date;
  /** Fuseau du CLUB : les plafonds jour/semaine se comptent en jours du club, pas en UTC. */
  timezone: string;
  /** Réservation en cours de traitement — exclue du comptage (elle n'est pas encore écrite,
   *  et se compter soi-même ferait rater le plafond dès la première place). */
  reservationId: string;
}

/**
 * Le plafond jour/semaine de cet abonnement est-il déjà consommé pour ce créneau ?
 *
 * ⚠️ **POINT DE PASSAGE UNIQUE** des trois chemins qui appliquent une couverture : la
 * réservation (`confirmReservation`), l'arrivée dans une partie ouverte (`joinOpenMatch`) et le
 * balayage de la caisse (`autoApplySubscriptionCoverage`). Trois comptages jumeaux finiraient
 * par diverger — et un plafond qui diverge fait payer un abonné.
 *
 * ⚠️ **Une couverture REMBOURSÉE ou posée sur une réservation ANNULÉE ne consomme rien.** Le
 * comptage ne filtrait que sur le couple (méthode, abonnement) : une réservation annulée — dont
 * le `Payment` SUBSCRIPTION survit, `autoRefundOnCancel` excluant volontairement cette méthode
 * (il n'y a pas d'argent à rendre) — et un départ de partie ouverte — dont la couverture est,
 * elle, bel et bien remboursée — brûlaient tous deux le droit du joueur. Un abonné « 1 par
 * jour » qui annulait puis rebookait le même jour se voyait réclamer le plein tarif, sans que
 * rien à l'écran ne l'explique.
 */
export async function subscriptionCapReached(
  db: Prisma.TransactionClient,
  sub: Pick<CoverageSub, 'id' | 'dailyCap' | 'weeklyCap'>,
  slot: Pick<CoverageSlot, 'startTime' | 'timezone' | 'reservationId'>,
): Promise<boolean> {
  if (sub.dailyCap == null && sub.weeklyCap == null) return false;
  const day = DateTime.fromJSDate(slot.startTime, { zone: slot.timezone });
  for (const [cap, start, end] of [
    [sub.dailyCap, day.startOf('day'), day.startOf('day').plus({ days: 1 })] as const,
    [sub.weeklyCap, day.startOf('week'), day.startOf('week').plus({ weeks: 1 })] as const,
  ]) {
    if (cap == null) continue;
    const used = await db.payment.count({
      where: {
        method: 'SUBSCRIPTION',
        sourceSubscriptionId: sub.id,
        status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] },
        reservation: {
          id: { not: slot.reservationId },
          status: 'CONFIRMED',
          startTime: { gte: start.toJSDate(), lt: end.toJSDate() },
        },
      },
    });
    if (used >= cap) return true;
  }
  return false;
}

/**
 * Le premier abonnement du joueur qui couvre cette place, et de combien — plafonds compris.
 *
 * ⚠️ L'abonnement est un DROIT ACQUIS, pas une option à cocher : il s'applique au moment où la
 * place est prise. Jusqu'au 2026-08-17, seuls la réservation et le balayage de la caisse le
 * savaient — un abonné qui REJOIGNAIT une partie ouverte se voyait réclamer sa part, et s'il
 * choisissait « payer en ligne » il payait par carte une place que son abonnement couvrait.
 */
export async function pickCoveringSubscription(
  db: Prisma.TransactionClient,
  args: { clubId: string; userId: string } & CoverageSlot,
): Promise<{ subscription: CoverageSub; coverCents: number } | null> {
  if (!(args.nominalShareCents > 0)) return null;
  return pickFromSubs(db, await loadCoveringSubscriptions(db, args), args);
}

/** Les abonnements en cours d'un joueur sur un club — à charger UNE fois pour une liste de
 *  parties, jamais par partie (`pickFromSubs` fait le reste sans retoucher la base tant
 *  qu'aucun plafond n'est posé). */
export async function loadCoveringSubscriptions(
  db: Prisma.TransactionClient,
  args: { clubId: string; userId: string },
): Promise<CoverageSub[]> {
  // `?? []` : jamais `undefined` en vrai Prisma (`findMany` renvoie toujours un tableau) —
  // c'est pour les suites existantes qui n'ont aucune raison de mocker cette lecture.
  return ((await db.subscription.findMany({
    where: { clubId: args.clubId, userId: args.userId, ...coveringWhere(new Date()) },
  })) ?? []) as CoverageSub[];
}

/**
 * Le club a-t-il RETIRÉ la couverture d'abonnement de cette place ?
 *
 * ⚠️ Un geste manuel du comptoir ne doit pas être défait par un automatisme. Sans ce
 * prédicat, annuler la couverture d'un abonné ne faisait RIEN à l'écran : le remboursement
 * partait bien, mais la page recharge en appelant `autoApplySubscriptionCoverage`, qui voyait
 * une place redevenue due et un abonné — et la recouvrait dans la seconde. Le caissier
 * appuyait sur un bouton qui semblait mort.
 *
 * ⚠️ La marque n'est PAS une colonne : c'est le remboursement lui-même qui la porte. C'est
 * exact sémantiquement, ça ne demande aucune migration, et surtout ça couvre le cas d'une
 * réservation SANS participants (le titulaire seul, qui n'a pas de ligne où poser un
 * drapeau) — que le balayage traite avec `participantId: null`.
 *
 * ⚠️ Seul le remboursement d'un paiement `SUBSCRIPTION` compte. Rembourser des espèces ne dit
 * rien de l'abonnement : le joueur a payé, le club lui a rendu, et son abonnement doit pouvoir
 * couvrir la place ensuite.
 *
 * ⚠️ Pour re-couvrir après coup, le comptoir a le bouton « Abo / Membre » : le retrait n'est
 * pas un cul-de-sac, il rend simplement la main au club.
 */
export function coverageWaived(
  payments: { method?: unknown; amount?: unknown; refundedAmount?: unknown }[],
): boolean {
  return payments.some((p) => {
    if (p.method !== 'SUBSCRIPTION') return false;
    const refunded = Number(p.refundedAmount);
    // Montant illisible ⇒ on ne bloque pas : le balayage garde son comportement d'avant
    // plutôt que de priver un abonné de sa couverture en silence.
    return Number.isFinite(refunded) && refunded > 0;
  });
}

/** Décision de couverture sur des abonnements DÉJÀ chargés. */
export async function pickFromSubs(
  db: Prisma.TransactionClient,
  subs: CoverageSub[],
  args: CoverageSlot,
): Promise<{ subscription: CoverageSub; coverCents: number } | null> {
  if (!(args.nominalShareCents > 0)) return null;
  for (const sub of subs) {
    const { covered, coverCents } = SubscriptionService.coverageFor(sub, {
      sportKey: args.sportKey,
      isOffPeak: args.isOffPeak,
      dueCents: args.nominalShareCents,
    });
    if (!covered || coverCents <= 0) continue;
    if (await subscriptionCapReached(db, sub, args)) continue;
    return { subscription: sub, coverCents };
  }
  return null;
}

/**
 * Un abonnement qui s'arrête ne couvre plus les créneaux À VENIR : retire ses couvertures des
 * réservations confirmées qui commencent à partir de `from` (l'arrêt immédiat, ou la date
 * d'arrêt programmée).
 *
 * ⚠️ Constaté en préprod le 2026-09-27 : une adhésion vendue, posée sur une réservation du
 * 2 octobre, puis annulée et remboursée — la réservation restait « payée par abonnement », par
 * un abonnement disparu. Le joueur jouait gratuitement sur de l'argent rendu.
 *
 * ⚠️ La couverture est SUPPRIMÉE, pas remboursée : ce n'est pas de l'argent (hors
 * `MONEY_METHODS`), et un remboursement la marquerait « renoncée » (`coverageWaived`), ce qui
 * empêcherait un AUTRE abonnement actif du joueur de la reprendre au balayage suivant.
 * ⚠️ Seules les couvertures INTACTES (`CAPTURED`) partent : une couverture déjà remboursée au
 * comptoir porte une ligne `Refund` et un geste humain, on n'y touche pas.
 * ⚠️ Les créneaux déjà joués (avant `from`) gardent leur couverture : l'abonnement était valide.
 */
export async function releaseCoverageFrom(
  db: Prisma.TransactionClient,
  subscriptionIds: string[],
  from: Date,
): Promise<number> {
  if (subscriptionIds.length === 0) return 0;
  const rows = await db.payment.findMany({
    where: {
      method: 'SUBSCRIPTION',
      sourceSubscriptionId: { in: subscriptionIds },
      status: 'CAPTURED',
      reservation: { status: 'CONFIRMED', startTime: { gte: from } },
    },
    select: { id: true, participantId: true },
  });
  if (!rows?.length) return 0;
  await db.payment.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  // Une place que la couverture seule avait réglée (rejoindre une partie) redevient à régler.
  for (const participantId of new Set(rows.map((r) => r.participantId).filter((x): x is string => !!x))) {
    const stillPaid = await db.payment.count({
      where: { participantId, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } },
    });
    if (stillPaid === 0) {
      await db.reservationParticipant.updateMany({
        where: { id: participantId, paymentStatus: 'PAID' },
        data: { paymentStatus: 'NONE' },
      });
    }
  }
  return rows.length;
}
