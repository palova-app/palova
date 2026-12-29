import { Prisma } from '@prisma/client';

/** Une tenue de place de plus de 10 min est expirée : elle ne bloque plus rien. */
export const HOLD_EXPIRY_MS = 10 * 60 * 1000;

/**
 * Qui occupe un créneau, et ce que ça coûterait de le lui retirer.
 *
 * ⚠️ UNE seule forme de conflit dans tout le produit. Elle est née pour les terrains bloqués
 * par une épreuve (`courtBlock.service`), et la création multi-terrains du planning la
 * réutilise telle quelle : deux formes divergeraient, et c'est le même écran qui les affiche
 * (`components/admin/agenda/CourtBlocksConflicts.tsx`).
 *
 * ⚠️ `holderName` à `null` veut dire « réservation du club » (aucun joueur rattaché) — pas
 * « nom inconnu ». L'écran l'écrit en toutes lettres.
 */
export interface SlotConflict {
  resourceId: string;
  startTime: string;
  endTime: string;
  reservationId: string;
  status: 'CONFIRMED' | 'PENDING';
  /** null = réservation du club (aucun joueur rattaché). */
  holderName: string | null;
  playerCount: number;
  paidCents: number;
}

/** Ce qu'il faut lire d'une réservation pour la NOMMER dans une liste de conflits. */
export const OCCUPANT_SELECT = {
  id: true, resourceId: true, status: true, startTime: true, endTime: true,
  user: { select: { firstName: true, lastName: true } },
  participants: { select: { id: true } },
  payments: {
    where: { status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } },
    select: { amount: true, refundedAmount: true },
  },
} satisfies Prisma.ReservationSelect;

export type OccupantRow = {
  id: string;
  resourceId: string;
  status: string;
  startTime: Date;
  endTime: Date;
  user: { firstName: string; lastName: string } | null;
  participants: Array<{ id: string }>;
  payments: Array<{ amount: unknown; refundedAmount: unknown }>;
};

/**
 * Le `where` des réservations qui OCCUPENT réellement un intervalle, sur un ou plusieurs
 * terrains : confirmées, ou en cours de paiement depuis moins de dix minutes.
 *
 * ⚠️ Une seule requête pour N terrains — jamais un `count` par terrain : c'est ce qui rend le
 * multi-terrains tenable, et c'est déjà ce que fait la pose des blocages d'une épreuve.
 */
export function occupantWhere(resourceIds: string[], startUtc: Date, endUtc: Date, now = Date.now()) {
  return {
    resourceId: { in: resourceIds },
    OR: [
      { status: 'CONFIRMED' as const },
      { status: 'PENDING' as const, createdAt: { gt: new Date(now - HOLD_EXPIRY_MS) } },
    ],
    startTime: { lt: endUtc },
    endTime: { gt: startUtc },
  };
}

const cents = (v: unknown) => {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) ? n : 0;
};

/** Une réservation occupante → la ligne que l'écran affiche avant de décider. */
export function toSlotConflict(row: OccupantRow): SlotConflict {
  return {
    resourceId: row.resourceId,
    startTime: row.startTime.toISOString(),
    endTime: row.endTime.toISOString(),
    reservationId: row.id,
    status: row.status as 'CONFIRMED' | 'PENDING',
    holderName: row.user ? `${row.user.firstName} ${row.user.lastName}` : null,
    playerCount: row.participants.length,
    paidCents: row.payments.reduce((s, p) => s + cents(p.amount) - cents(p.refundedAmount), 0),
  };
}

/** Le premier occupant d'un terrain sur un intervalle, ou `undefined`. */
export function findOccupant(rows: OccupantRow[], resourceId: string, startUtc: Date, endUtc: Date) {
  return rows.find((b) => b.resourceId === resourceId && b.startTime < endUtc && b.endTime > startUtc);
}
