import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';

const ZONE = 'Europe/Paris';

export interface PlatformFeeLine {
  paymentId: string;
  createdAt: string;
  feeCents: number;
  receiptNo: number | null;
  /** Ce que le joueur a payé (part du club, hors frais). */
  clubAmount: string;
  /** Le club a rendu son prix au joueur (le joueur a renoncé lui-même : le frais reste dû). */
  refunded: boolean;
}

export interface PlatformFeeStatement {
  month: string; // YYYY-MM (heure de Paris)
  totalCents: number;
  count: number;
  lines: PlatformFeeLine[];
  /** 12 derniers mois avec un total, du plus récent au plus ancien (pour la navigation). */
  months: Array<{ month: string; totalCents: number }>;
  vatNotice: string;
  /** Facture téléchargeable : mois clos avec des frais. `number` si elle est déjà émise. */
  invoice: { available: boolean; number: string | null };
}

/** Mention TVA : Palova (auto-entrepreneur) est en franchise en base. */
export const PLATFORM_FEE_VAT_NOTICE = 'TVA non applicable, art. 293 B du CGI';

function monthBounds(month: string): { from: Date; to: Date } {
  const start = DateTime.fromFormat(month, 'yyyy-MM', { zone: ZONE });
  if (!start.isValid) throw new Error('VALIDATION_ERROR');
  return { from: start.toJSDate(), to: start.plus({ months: 1 }).toJSDate() };
}

/**
 * Relevé des frais de réservation en ligne Palova d'un club : ce que Stripe a retenu pour
 * Palova sur les paiements du club, mois par mois. Un frais rendu au joueur
 * (`platformFeeRefunded`) n'y figure pas.
 */
export async function platformFeeStatement(clubId: string, month?: string): Promise<PlatformFeeStatement> {
  const current = month ?? DateTime.now().setZone(ZONE).toFormat('yyyy-MM');
  const { from, to } = monthBounds(current);
  const where = { clubId, platformFeeCents: { gt: 0 }, platformFeeRefunded: false };

  const rows = await prisma.payment.findMany({
    where: { ...where, createdAt: { gte: from, lt: to } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, platformFeeCents: true, receiptNo: true, amount: true, refundedAmount: true },
  });
  const lines = rows.map((r) => ({
    paymentId: r.id,
    createdAt: r.createdAt.toISOString(),
    feeCents: r.platformFeeCents ?? 0,
    receiptNo: r.receiptNo,
    clubAmount: Number(r.amount).toFixed(2),
    refunded: Number(r.refundedAmount ?? 0) > 0,
  }));

  const yearAgo = DateTime.now().setZone(ZONE).startOf('month').minus({ months: 11 }).toJSDate();
  const recent = await prisma.payment.findMany({
    where: { ...where, createdAt: { gte: yearAgo } },
    select: { createdAt: true, platformFeeCents: true },
  });
  const byMonth = new Map<string, number>();
  for (const r of recent) {
    const m = DateTime.fromJSDate(r.createdAt).setZone(ZONE).toFormat('yyyy-MM');
    byMonth.set(m, (byMonth.get(m) ?? 0) + (r.platformFeeCents ?? 0));
  }
  const months = [...byMonth.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([m, totalCents]) => ({ month: m, totalCents }));

  const total = lines.reduce((s, l) => s + l.feeCents, 0);
  const closed = current < DateTime.now().setZone(ZONE).toFormat('yyyy-MM');
  const issued = closed
    ? await prisma.platformFeeInvoice.findUnique({ where: { clubId_month: { clubId, month: current } } })
    : null;

  return {
    month: current,
    totalCents: total,
    count: lines.length,
    lines,
    months,
    vatNotice: PLATFORM_FEE_VAT_NOTICE,
    invoice: { available: closed && total > 0, number: issued ? `PAL-${issued.issuedAt.getFullYear()}-${String(issued.number).padStart(5, '0')}` : null },
  };
}
