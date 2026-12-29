import PDFDocument from 'pdfkit';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { PLATFORM_FEE_VAT_NOTICE } from './platformFeeStatement.service';

/**
 * Factures mensuelles des frais de réservation en ligne Palova.
 *
 * Le frais est une **commission due par le club** à Palova (conditions club, art. 4), retenue
 * par Stripe sur chaque paiement en ligne : vente entre professionnels → une facture par club et
 * par mois (art. 289 du CGI), déjà acquittée puisque la retenue a eu lieu.
 *
 * ⚠️ Numérotation CONTINUE propre à Palova (tous clubs confondus) : `max(number) + 1` dans une
 * transaction Serializable, `number` unique. Jamais de trou ni de doublon.
 * ⚠️ Une facture émise ne change plus : montant et identité du client sont figés à l'émission
 * (`clientSnapshot`). Un frais rendu APRÈS émission appelle un avoir (à la main, rare).
 * ⚠️ Seuls les mois CLOS se facturent (le mois en cours bouge encore).
 */

const ZONE = 'Europe/Paris';

/** Émetteur — mêmes informations que les mentions légales (frontend/lib/platform/platformContent.ts). */
export const PALOVA_ISSUER = {
  name: 'Exemple Studio',
  owner: 'Emil Norvilède, entrepreneur individuel (EI)',
  address: ['1 rue de l’Exemple', '75000 Paris, France'],
  siren: '123456789',
  siret: '12345678900014',
  email: 'contact@palova.fr',
};

export interface InvoiceClientSnapshot {
  clubName: string;
  legalEntityName: string | null;
  legalForm: string | null;
  siret: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
}

export function currentMonth(now = new Date()): string {
  return DateTime.fromJSDate(now).setZone(ZONE).toFormat('yyyy-MM');
}

export function isClosedMonth(month: string, now = new Date()): boolean {
  return /^\d{4}-\d{2}$/.test(month) && month < currentMonth(now);
}

function monthBounds(month: string): { from: Date; to: Date } {
  const start = DateTime.fromFormat(month, 'yyyy-MM', { zone: ZONE });
  if (!start.isValid) throw new Error('VALIDATION_ERROR');
  return { from: start.toJSDate(), to: start.plus({ months: 1 }).toJSDate() };
}

/** Frais à facturer : ceux des paiements du mois, hors frais rendus au joueur. */
async function monthFees(clubId: string, month: string) {
  const { from, to } = monthBounds(month);
  const agg = await prisma.payment.aggregate({
    where: { clubId, platformFeeCents: { gt: 0 }, platformFeeRefunded: false, createdAt: { gte: from, lt: to } },
    _sum: { platformFeeCents: true },
    _count: { _all: true },
  });
  return { totalCents: agg._sum.platformFeeCents ?? 0, paymentCount: agg._count._all };
}

/**
 * Émet (une seule fois) la facture d'un club pour un mois clos. Idempotent : renvoie la facture
 * existante si elle a déjà été émise, `null` s'il n'y a rien à facturer.
 */
export async function issuePlatformFeeInvoice(clubId: string, month: string, now = new Date()) {
  if (!isClosedMonth(month, now)) throw new Error('MONTH_NOT_CLOSED');
  const existing = await prisma.platformFeeInvoice.findUnique({ where: { clubId_month: { clubId, month } } });
  if (existing) return existing;

  const { totalCents, paymentCount } = await monthFees(clubId, month);
  if (totalCents <= 0) return null;

  const club = await prisma.club.findUnique({
    where: { id: clubId },
    select: { name: true, legalEntityName: true, legalForm: true, siret: true, address: true, postalCode: true, city: true },
  });
  if (!club) throw new Error('CLUB_NOT_FOUND');
  const clientSnapshot: InvoiceClientSnapshot = {
    clubName: club.name, legalEntityName: club.legalEntityName, legalForm: club.legalForm,
    siret: club.siret, address: club.address, postalCode: club.postalCode, city: club.city,
  };

  try {
    return await serializableTx(async (tx) => {
      const again = await tx.platformFeeInvoice.findUnique({ where: { clubId_month: { clubId, month } } });
      if (again) return again;
      const last = await tx.platformFeeInvoice.aggregate({ _max: { number: true } });
      return tx.platformFeeInvoice.create({
        data: {
          number: (last._max.number ?? 0) + 1, clubId, month, totalCents, paymentCount,
          clientSnapshot: clientSnapshot as unknown as object,
        },
      });
    });
  } catch (e) {
    // Course perdue sur (club, mois) avec un autre émetteur : la facture existe désormais.
    const won = await prisma.platformFeeInvoice.findUnique({ where: { clubId_month: { clubId, month } } });
    if (won) return won;
    throw e;
  }
}

/** Émet les factures du mois clos précédent pour tous les clubs ayant perçu des frais. */
export async function issueAllPlatformFeeInvoices(now = new Date()): Promise<number> {
  const month = DateTime.fromJSDate(now).setZone(ZONE).minus({ months: 1 }).toFormat('yyyy-MM');
  const { from, to } = monthBounds(month);
  const clubs = await prisma.payment.groupBy({
    by: ['clubId'],
    where: { platformFeeCents: { gt: 0 }, platformFeeRefunded: false, createdAt: { gte: from, lt: to }, clubId: { not: null } },
  });
  let issued = 0;
  for (const c of clubs) {
    if (c.clubId && await issuePlatformFeeInvoice(c.clubId, month, now)) issued++;
  }
  return issued;
}

export function invoiceNumberLabel(inv: { number: number; issuedAt: Date }): string {
  return `PAL-${inv.issuedAt.getFullYear()}-${String(inv.number).padStart(5, '0')}`;
}

const eur = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`;

function monthLabel(month: string): string {
  const s = DateTime.fromFormat(month, 'yyyy-MM', { zone: ZONE }).setLocale('fr').toFormat('LLLL yyyy');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Rend la facture en PDF (A4). */
export function renderPlatformFeeInvoicePdf(inv: {
  number: number; month: string; totalCents: number; paymentCount: number; issuedAt: Date; clientSnapshot: unknown;
}): Promise<Buffer> {
  const client = inv.clientSnapshot as InvoiceClientSnapshot;
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Facture ${invoiceNumberLabel(inv)}`, Author: PALOVA_ISSUER.name } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const { from, to } = monthBounds(inv.month);
  const periodEnd = DateTime.fromJSDate(to).setZone(ZONE).minus({ days: 1 });
  const fmt = (d: DateTime) => d.setLocale('fr').toFormat('dd/MM/yyyy');
  const issued = DateTime.fromJSDate(inv.issuedAt).setZone(ZONE);

  // Émetteur
  doc.font('Helvetica-Bold').fontSize(16).text(PALOVA_ISSUER.name);
  doc.font('Helvetica').fontSize(9).fillColor('#444')
    .text(PALOVA_ISSUER.owner)
    .text(PALOVA_ISSUER.address.join(' — '))
    .text(`SIREN ${PALOVA_ISSUER.siren} — SIRET ${PALOVA_ISSUER.siret}`)
    .text(PALOVA_ISSUER.email);

  // Titre
  doc.moveDown(1.5).fillColor('#000').font('Helvetica-Bold').fontSize(20).text('FACTURE');
  doc.font('Helvetica').fontSize(10)
    .text(`N° ${invoiceNumberLabel(inv)}`)
    .text(`Date d'émission : ${fmt(issued)}`)
    .text(`Période : du ${fmt(DateTime.fromJSDate(from).setZone(ZONE))} au ${fmt(periodEnd)}`);

  // Client
  doc.moveDown(1).font('Helvetica-Bold').text('Client');
  doc.font('Helvetica');
  [
    client.legalEntityName || client.clubName,
    client.legalEntityName && client.legalEntityName !== client.clubName ? `Club : ${client.clubName}` : null,
    client.legalForm ? `Forme : ${client.legalForm}` : null,
    client.address || null,
    [client.postalCode, client.city].filter(Boolean).join(' ') || null,
    client.siret ? `SIRET ${client.siret}` : null,
  ].filter((l): l is string => !!l).forEach((l) => doc.text(l));

  // Lignes
  doc.moveDown(1.5);
  const y = doc.y;
  doc.font('Helvetica-Bold').fontSize(10)
    .text('Désignation', 50, y).text('Qté', 330, y, { width: 50, align: 'right' })
    .text('Montant', 430, y, { width: 115, align: 'right' });
  doc.moveTo(50, y + 15).lineTo(545, y + 15).strokeColor('#999').stroke();
  doc.font('Helvetica').fontSize(10);
  const y2 = y + 24;
  doc.text(`Commission de service — réservations en ligne Palova, ${monthLabel(inv.month)}`, 50, y2, { width: 270 })
    .text(`${inv.paymentCount} paiement${inv.paymentCount > 1 ? 's' : ''}`, 300, y2, { width: 80, align: 'right' })
    .text(eur(inv.totalCents), 430, y2, { width: 115, align: 'right' });
  const y3 = Math.max(doc.y, y2 + 28) + 10;
  doc.moveTo(50, y3).lineTo(545, y3).stroke();
  doc.font('Helvetica-Bold')
    .text('Total acquitté', 300, y3 + 10, { width: 120, align: 'right' })
    .text(eur(inv.totalCents), 430, y3 + 10, { width: 115, align: 'right' });

  // Mentions
  doc.font('Helvetica').fontSize(9).fillColor('#333').text('', 50, y3 + 45);
  doc.text(`${PLATFORM_FEE_VAT_NOTICE}.`)
    .moveDown(0.5)
    .text('Facture acquittée : montant déjà retenu par Stripe sur les paiements en ligne de la période (conditions Palova pour les clubs, art. 4). Aucun montant restant dû.')
    .moveDown(0.5)
    .text('Pour tout retard de paiement : pénalités au taux de la BCE majoré de 10 points et indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce). Pas d’escompte pour paiement anticipé.');

  doc.end();
  return done;
}
