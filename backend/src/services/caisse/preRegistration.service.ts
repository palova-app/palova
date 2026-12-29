import { Prisma, PreRegistrationStatus } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { ensureActiveMembership } from '../club/membership';
import { COVERING_STATUSES, planSellability, toSellabilityShape } from '../subscription/subscriptionPeriod';
import { notifyPreRegistrationCreated, notifyPreRegistrationDecided } from '../../email/notifications';

/**
 * Pré-inscription à une offre (adhésion ou carnet) : le joueur DEMANDE, le club accepte ou
 * refuse, la vente a lieu au comptoir.
 *
 * ⚠️ Une demande ne couvre JAMAIS rien. L'adhésion n'existe qu'une fois vendue
 * (`sellSubscription` / `sellPackage`), qui solde la demande par
 * `settleAcceptedPreRegistration`. Un statut « adhésion en attente » sur `Subscription`
 * aurait dû être filtré aux sept endroits qui décident « ce joueur est-il couvert ? » —
 * un seul oubli et un joueur jouait sans avoir payé.
 *
 * Spec : docs/superpowers/specs/2026-09-27-pre-inscription-offres-design.md
 */
export const MAX_PRE_REGISTRATION_COMMENT = 500;
const OPEN: PreRegistrationStatus[] = ['PENDING', 'ACCEPTED'];

const LIST_SELECT = {
  id: true, status: true, comment: true, decisionNote: true, createdAt: true, decidedAt: true,
  plan: { select: { id: true, name: true, periodPrice: true, periodMonths: true } },
  packageTemplate: { select: { id: true, name: true, price: true } },
} as const;

function cleanText(raw: string | null | undefined): string | null {
  const c = (raw ?? '').trim();
  if (c.length > MAX_PRE_REGISTRATION_COMMENT) throw new Error('VALIDATION_ERROR');
  return c || null;
}

/** Une notification en échec ne défait jamais la demande ni la décision : elles sont écrites. */
function quietly(p: Promise<void>): Promise<void> {
  return p.catch((e) => { console.error('[preRegistration:notify]', (e as Error).message); });
}

export class PreRegistrationService {
  async requestPlan(slug: string, userId: string, planId: string, comment: string | null) {
    // La demande rattache le joueur au club s'il n'en est pas membre (le club doit le voir dans
    // ses membres pour l'encaisser) — même règle qu'une réservation.
    const { id: clubId } = await ensureActiveMembership(slug, userId);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || plan.clubId !== clubId || !plan.isActive || !plan.preRegistration) throw new Error('OFFER_NOT_FOUND');
    // Canal COUNTER : c'est au comptoir que la vente aura lieu.
    const { sellable } = planSellability(toSellabilityShape(plan), new Date(), { canSellOnline: false, channel: 'COUNTER' });
    if (!sellable) throw new Error('PLAN_NOT_SELLABLE');
    const cleaned = cleanText(comment);

    const open = await prisma.offerPreRegistration.findFirst({
      where: { userId, planId, status: { in: OPEN } }, select: { id: true },
    });
    if (open) throw new Error('PRE_REGISTRATION_EXISTS');
    const running = await prisma.subscription.findFirst({
      where: { userId, planId, status: { in: [...COVERING_STATUSES] }, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (running) throw new Error('ALREADY_SUBSCRIBED');

    const created = await prisma.offerPreRegistration.create({
      data: { clubId, userId, planId, comment: cleaned }, select: LIST_SELECT,
    });
    await quietly(notifyPreRegistrationCreated(created.id));
    return created;
  }

  async requestPackage(slug: string, userId: string, templateId: string, comment: string | null) {
    const { id: clubId } = await ensureActiveMembership(slug, userId);
    const tpl = await prisma.packageTemplate.findUnique({ where: { id: templateId } });
    if (!tpl || tpl.clubId !== clubId || !tpl.isActive || !tpl.preRegistration) throw new Error('OFFER_NOT_FOUND');
    const cleaned = cleanText(comment);
    // Un carnet se rachète : pas de garde « déjà en cours », seulement « une demande ouverte ».
    const open = await prisma.offerPreRegistration.findFirst({
      where: { userId, packageTemplateId: templateId, status: { in: OPEN } }, select: { id: true },
    });
    if (open) throw new Error('PRE_REGISTRATION_EXISTS');

    const created = await prisma.offerPreRegistration.create({
      data: { clubId, userId, packageTemplateId: templateId, comment: cleaned }, select: LIST_SELECT,
    });
    await quietly(notifyPreRegistrationCreated(created.id));
    return created;
  }

  /** Les demandes du joueur dans ce club, les plus récentes d'abord. */
  async listMine(slug: string, userId: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    return prisma.offerPreRegistration.findMany({
      where: { clubId: club.id, userId }, orderBy: { createdAt: 'desc' }, take: 50, select: LIST_SELECT,
    });
  }

  async cancelMine(slug: string, userId: string, id: string) {
    const row = await prisma.offerPreRegistration.findUnique({
      where: { id }, select: { id: true, userId: true, status: true, club: { select: { slug: true } } },
    });
    if (!row || row.userId !== userId || row.club.slug !== slug) throw new Error('PRE_REGISTRATION_NOT_FOUND');
    if (row.status !== 'PENDING') throw new Error('PRE_REGISTRATION_NOT_PENDING');
    return prisma.offerPreRegistration.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  /** La file du club : en attente d'abord (ordre de l'enum), puis acceptées à encaisser. */
  async listForClub(clubId: string) {
    return prisma.offerPreRegistration.findMany({
      where: { clubId, status: { in: OPEN } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      select: { ...LIST_SELECT, user: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } },
    });
  }

  async accept(clubId: string, id: string, staffUserId: string) {
    await this.assertPending(clubId, id);
    const updated = await prisma.offerPreRegistration.update({
      where: { id }, data: { status: 'ACCEPTED', decidedByUserId: staffUserId, decidedAt: new Date() },
    });
    await quietly(notifyPreRegistrationDecided(id));
    return updated;
  }

  async refuse(clubId: string, id: string, staffUserId: string, note: string | null | undefined) {
    await this.assertPending(clubId, id);
    const updated = await prisma.offerPreRegistration.update({
      where: { id },
      data: { status: 'REFUSED', decisionNote: cleanText(note), decidedByUserId: staffUserId, decidedAt: new Date() },
    });
    await quietly(notifyPreRegistrationDecided(id));
    return updated;
  }

  private async assertPending(clubId: string, id: string) {
    const row = await prisma.offerPreRegistration.findUnique({ where: { id }, select: { clubId: true, status: true } });
    if (!row || row.clubId !== clubId) throw new Error('PRE_REGISTRATION_NOT_FOUND');
    if (row.status !== 'PENDING') throw new Error('PRE_REGISTRATION_NOT_PENDING');
  }
}

/**
 * Solde la demande ACCEPTÉE de ce joueur pour cette offre, dans la transaction de la vente.
 *
 * ⚠️ Appelé par TOUTE vente au comptoir de l'offre (bouton « Encaisser » ou vente faite à la
 * main) : sinon une demande resterait « à encaisser » pour toujours après une vente faite
 * sans passer par le bouton.
 */
export async function settleAcceptedPreRegistration(
  tx: Prisma.TransactionClient,
  args: { clubId: string; userId: string; planId?: string; packageTemplateId?: string; subscriptionId?: string; memberPackageId?: string },
): Promise<void> {
  const { clubId, userId, planId, packageTemplateId, subscriptionId, memberPackageId } = args;
  await tx.offerPreRegistration.updateMany({
    where: { clubId, userId, ...(planId ? { planId } : { packageTemplateId }), status: 'ACCEPTED' },
    data: {
      status: 'PAID', paidAt: new Date(),
      ...(subscriptionId ? { subscriptionId } : {}),
      ...(memberPackageId ? { memberPackageId } : {}),
    },
  });
}
