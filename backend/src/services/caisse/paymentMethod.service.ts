import { prisma } from '../../db/prisma';
import { StripeService } from './stripe.service';
import { COVERING_STATUSES } from '../subscription/subscriptionPeriod';

/** Ce que le retrait de la carte casserait — annoncé au joueur, jamais bloquant. */
export interface MyPaymentMethodBlocking {
  /** Abonnements reconduits que Stripe ne pourrait plus prélever. */
  recurringSubscriptions: number;
  /** Le club exige une empreinte : la prochaine réservation la redemandera. */
  fingerprintRequired: boolean;
}

export interface MyPaymentMethod {
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  blocking: MyPaymentMethodBlocking;
}

interface ClubForCard {
  id: string;
  requireCardFingerprint: boolean;
  stripeAccountId: string | null;
}

/** Carte enregistrée du joueur sur un club (compte Stripe connecté). Lecture + retrait. */
export class PaymentMethodService {
  private stripe = new StripeService();

  private async clubActive(slug: string): Promise<ClubForCard> {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { id: true, status: true, requireCardFingerprint: true, stripeAccountId: true },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    return {
      id: club.id,
      requireCardFingerprint: club.requireCardFingerprint,
      stripeAccountId: club.stripeAccountId,
    };
  }

  /**
   * ⚠️ `fingerprintRequired` est le MIROIR EXACT de la condition serveur de
   * `confirmReservation` (`club.requireCardFingerprint && club.stripeAccountId`) : les deux
   * doivent rester d'accord, sinon l'écran annonce une conséquence qui n'arrivera pas — ou,
   * pire, tait celle qui arrivera.
   */
  private async blockingFor(club: ClubForCard, userId: string): Promise<MyPaymentMethodBlocking> {
    const recurringSubscriptions = await prisma.subscription.count({
      where: {
        clubId: club.id, userId,
        billingMode: 'RECURRING',
        status: { in: [...COVERING_STATUSES] },
        stripeSubscriptionId: { not: null },
      },
    });
    return {
      recurringSubscriptions,
      fingerprintRequired: !!club.requireCardFingerprint && !!club.stripeAccountId,
    };
  }

  async getMyPaymentMethod(slug: string, userId: string): Promise<MyPaymentMethod | null> {
    const club = await this.clubActive(slug);
    const sc = await prisma.clubStripeCustomer.findUnique({
      where: { clubId_userId: { clubId: club.id, userId } },
      select: { defaultPaymentMethodId: true, cardBrand: true, cardLast4: true, cardExpMonth: true, cardExpYear: true },
    });
    if (!sc?.defaultPaymentMethodId) return null;
    const blocking = await this.blockingFor(club, userId);
    if (sc.cardLast4) {
      return { brand: sc.cardBrand, last4: sc.cardLast4, expMonth: sc.cardExpMonth, expYear: sc.cardExpYear, blocking };
    }
    // Carte « legacy » (enregistrée avant le stockage des détails) : backfill paresseux, best-effort.
    try {
      const details = await this.stripe.getCardDetails(club.id, sc.defaultPaymentMethodId);
      if (details) {
        await prisma.clubStripeCustomer.update({
          where: { clubId_userId: { clubId: club.id, userId } },
          data: { cardBrand: details.brand, cardLast4: details.last4, cardExpMonth: details.expMonth, cardExpYear: details.expYear },
        });
        return { ...details, blocking };
      }
    } catch {
      // Jamais bloquant : on renvoie une forme dégradée plutôt que de casser le profil.
    }
    return { brand: null, last4: null, expMonth: null, expYear: null, blocking };
  }

  async removeMyPaymentMethod(slug: string, userId: string): Promise<{ ok: true }> {
    const club = await this.clubActive(slug);
    const sc = await prisma.clubStripeCustomer.findUnique({
      where: { clubId_userId: { clubId: club.id, userId } },
      select: { defaultPaymentMethodId: true },
    });
    if (!sc?.defaultPaymentMethodId) return { ok: true };
    try {
      await this.stripe.detachCard(club.id, sc.defaultPaymentMethodId);
    } catch {
      // Best-effort : carte déjà détachée / erreur transitoire ne doit pas bloquer le retrait local.
    }
    await prisma.clubStripeCustomer.update({
      where: { clubId_userId: { clubId: club.id, userId } },
      data: { defaultPaymentMethodId: null, cardBrand: null, cardLast4: null, cardExpMonth: null, cardExpYear: null },
    });
    return { ok: true };
  }
}
