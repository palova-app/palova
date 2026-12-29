import { stripe } from '../../db/stripe';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { LEGAL_SOCLE_SELECT, clubLegalComplete } from '../club/legalSocle';
import { COVERING_STATUSES } from '../subscription/subscriptionPeriod';
import { platformFeeCents } from './platformFee';

/**
 * Frais de réservation en ligne (0,10 € / place, `platformFee.ts`) sur un paiement à l'unité :
 * le joueur paie prix du club + frais, Stripe retient le frais pour Palova
 * (`application_fee_amount`). Interrupteur éteint → aucun champ ajouté, payload identique à
 * avant. Les metadata permettent de retrouver la part du club (`clubAmountOfIntent`).
 */
function withPlatformFee(clubAmountCents: number, places: number): {
  amount: number; fee: number; application_fee_amount?: number; meta: Record<string, string>;
} {
  const fee = platformFeeCents(places);
  if (fee === 0) return { amount: clubAmountCents, fee: 0, meta: {} };
  return {
    amount: clubAmountCents + fee,
    fee,
    application_fee_amount: fee,
    meta: { clubAmountCents: String(clubAmountCents), platformFeeCents: String(fee), places: String(places) },
  };
}

/**
 * Fin de la période de facturation courante. Depuis l'API 2026-05-27 elle vit sur l'ITEM
 * d'abonnement et non plus sur la Subscription : on lit l'item d'abord, en gardant le champ
 * de premier niveau en repli (comptes encore épinglés à une version antérieure). `null` si
 * aucun des deux n'est présent — l'appelant retombe alors sur son propre calcul de période.
 */
function currentPeriodEndOf(sub: {
  items?: { data?: Array<{ current_period_end?: number }> };
  current_period_end?: number;
}): Date | null {
  const ts = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
  return typeof ts === 'number' ? new Date(ts * 1000) : null;
}

export class StripeService {
  /** Porte commune des 5 méthodes qui déplacent de l'argent en ligne : Stripe ACTIVE ET socle
   *  légal complet (collecter avant de vendre, cf. legalSocle.ts). Erreur distincte de
   *  STRIPE_NOT_CONFIGURED pour un diagnostic lisible côté admin (LegalBanner). */
  private async assertCanSellOnline(clubId: string): Promise<{ stripeAccountId: string }> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: { stripeAccountId: true, stripeAccountStatus: true, ...LEGAL_SOCLE_SELECT },
    });
    if (!club?.stripeAccountId || club.stripeAccountStatus !== 'ACTIVE') throw new Error('STRIPE_NOT_CONFIGURED');
    if (!clubLegalComplete(club)) throw new Error('LEGAL_INFO_INCOMPLETE');
    return { stripeAccountId: club.stripeAccountId };
  }

  async createConnectedAccount(clubId: string, refreshUrl: string, returnUrl: string): Promise<string> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');

    let accountId = club.stripeAccountId;

    if (!accountId) {
      // ⚠️ Compte « Standard » (propriétés controller, recommandées par Stripe), JAMAIS Express
      // (décision 2026-11-29) : le club paie lui-même Stripe (`fees.payer: account`) → AUCUN
      // frais Connect pour Palova (Express = ~2 €/compte actif/mois + 0,25 % + 0,10 €/virement à
      // la charge de la plateforme), et Stripe porte les soldes négatifs (`losses.payments:
      // stripe`), pas Palova. Le frais de réservation en ligne (`application_fee_amount`) marche
      // pareil en direct charge. Le club a son propre tableau de bord Stripe complet.
      const account = await stripe.accounts.create({
        controller: {
          fees: { payer: 'account' },
          losses: { payments: 'stripe' },
          stripe_dashboard: { type: 'full' },
          requirement_collection: 'stripe',
        },
        country: 'FR',
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      });
      accountId = account.id;
      await prisma.club.update({
        where: { id: clubId },
        data: { stripeAccountId: accountId, stripeAccountStatus: 'PENDING' },
      });
    }

    const link = await stripe.accountLinks.create({
      account: accountId!,
      refresh_url: refreshUrl,
      return_url: returnUrl,
      type: 'account_onboarding',
    });
    return link.url;
  }

  async syncAccountStatus(clubId: string): Promise<string> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: { stripeAccountId: true },
    });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');

    const account = await stripe.accounts.retrieve(club.stripeAccountId);
    const status = account.charges_enabled ? 'ACTIVE'
      : account.details_submitted ? 'RESTRICTED'
      : 'PENDING';

    await prisma.club.update({ where: { id: clubId }, data: { stripeAccountStatus: status as any } });
    return status;
  }

  async createLoginLink(clubId: string): Promise<string> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: { stripeAccountId: true, stripeAccountStatus: true },
    });
    if (!club?.stripeAccountId || club.stripeAccountStatus !== 'ACTIVE') throw new Error('STRIPE_NOT_CONFIGURED');

    // Les liens de connexion n'existent que pour le tableau de bord Express (anciens comptes de
    // test). Un compte Standard a son propre tableau de bord Stripe complet : le club s'y
    // connecte directement avec ses identifiants Stripe.
    const account = await stripe.accounts.retrieve(club.stripeAccountId);
    const dashboard = (account as { controller?: { stripe_dashboard?: { type?: string } }; type?: string });
    const isExpress = dashboard.controller?.stripe_dashboard?.type === 'express' || dashboard.type === 'express';
    if (!isExpress) return 'https://dashboard.stripe.com/';
    const link = await stripe.accounts.createLoginLink(club.stripeAccountId);
    return link.url;
  }

  async createOrGetCustomer(clubId: string, userId: string) {
    const existing = await prisma.clubStripeCustomer.findUnique({
      where: { clubId_userId: { clubId, userId } },
    });
    if (existing) return existing;

    const [club, user] = await Promise.all([
      prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
    ]);
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    if (!user) throw new Error('USER_NOT_FOUND');

    const customer = await stripe.customers.create(
      { email: user.email ?? undefined },
      { stripeAccount: club.stripeAccountId },
    );

    return prisma.clubStripeCustomer.create({
      data: { clubId, userId, stripeCustomerId: customer.id },
    });
  }

  /**
   * Crée une CustomerSession pour ré-afficher la carte enregistrée du joueur
   * (pré-sélectionnée) dans le PaymentElement. Le filtre allow_redisplay inclut
   * 'unspecified' pour faire apparaître les cartes déjà enregistrées sans muter
   * le PaymentMethod. Best-effort : tout échec renvoie null → le PaymentElement
   * retombe sur le formulaire vierge, le paiement n'échoue jamais.
   */
  private async buildCustomerSession(
    stripeAccountId: string,
    stripeCustomerId: string,
  ): Promise<string | null> {
    try {
      const cs = await stripe.customerSessions.create(
        {
          customer: stripeCustomerId,
          components: {
            payment_element: {
              enabled: true,
              features: {
                payment_method_redisplay: 'enabled',
                payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
              },
            },
          },
        },
        { stripeAccount: stripeAccountId },
      );
      return cs.client_secret ?? null;
    } catch {
      return null;
    }
  }

  async createPaymentIntent(params: {
    clubId: string;
    userId: string;
    reservationId: string;
    amountCents: number;
    /** Règlement de la part d'un joueur qui a rejoint une partie ouverte (pas le checkout). */
    participantId?: string;
    /** Nombre de places payées (frais de réservation en ligne). */
    places: number;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null; platformFeeCents: number; totalCents: number }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);

    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const f = withPlatformFee(params.amountCents, params.places);

    const pi = await stripe.paymentIntents.create(
      {
        amount: f.amount,
        ...(f.application_fee_amount ? { application_fee_amount: f.application_fee_amount } : {}),
        currency: 'eur',
        customer: customer.stripeCustomerId,
        setup_future_usage: 'off_session',
        // Carte bancaire uniquement : la carte enregistrée sert d'empreinte anti no-show
        // et de moyen de débit off-session (liste d'attente). Les portefeuilles type Link
        // n'exposent pas de marque/4 chiffres/expiration et sont peu fiables off-session.
        payment_method_types: ['card'],
        metadata: {
          reservationId: params.reservationId,
          clubId: params.clubId,
          ...(params.participantId ? { participantId: params.participantId } : {}),
          ...f.meta,
        },
      },
      { stripeAccount: stripeAccountId },
    );

    if (!pi.client_secret) throw new Error('STRIPE_ERROR');
    const customerSessionClientSecret = await this.buildCustomerSession(
      stripeAccountId, customer.stripeCustomerId,
    );
    return { clientSecret: pi.client_secret, customerSessionClientSecret, platformFeeCents: f.fee, totalCents: f.amount };
  }

  async createSetupIntent(params: {
    clubId: string;
    userId: string;
    reservationId: string;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);

    const customer = await this.createOrGetCustomer(params.clubId, params.userId);

    const si = await stripe.setupIntents.create(
      {
        customer: customer.stripeCustomerId,
        usage: 'off_session',
        payment_method_types: ['card'],
        metadata: { reservationId: params.reservationId, clubId: params.clubId },
      },
      { stripeAccount: stripeAccountId },
    );

    if (!si.client_secret) throw new Error('STRIPE_ERROR');
    return { clientSecret: si.client_secret, customerSessionClientSecret: null };
  }

  private regMetaKey(kind: 'tournament' | 'event'): 'tournamentRegistrationId' | 'eventRegistrationId' {
    return kind === 'tournament' ? 'tournamentRegistrationId' : 'eventRegistrationId';
  }

  async createRegistrationPaymentIntent(params: {
    clubId: string; userId: string; registrationId: string; kind: 'tournament' | 'event'; amountCents: number;
    /** Places payées : 2 pour un tournoi (le binôme), 1 pour un event. */
    places: number;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null; platformFeeCents: number; totalCents: number }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);
    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const f = withPlatformFee(params.amountCents, params.places);
    const pi = await stripe.paymentIntents.create(
      {
        amount: f.amount, currency: 'eur', customer: customer.stripeCustomerId,
        ...(f.application_fee_amount ? { application_fee_amount: f.application_fee_amount } : {}),
        setup_future_usage: 'off_session',
        // Carte bancaire uniquement (cf. createPaymentIntent) : la carte enregistrée
        // sert d'empreinte + de débit off-session à la promotion depuis la liste d'attente.
        payment_method_types: ['card'],
        metadata: { [this.regMetaKey(params.kind)]: params.registrationId, clubId: params.clubId, ...f.meta },
      },
      { stripeAccount: stripeAccountId },
    );
    if (!pi.client_secret) throw new Error('STRIPE_ERROR');
    const customerSessionClientSecret = await this.buildCustomerSession(
      stripeAccountId, customer.stripeCustomerId,
    );
    return { clientSecret: pi.client_secret, customerSessionClientSecret, platformFeeCents: f.fee, totalCents: f.amount };
  }

  async createRegistrationSetupIntent(params: {
    clubId: string; userId: string; registrationId: string; kind: 'tournament' | 'event';
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);
    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const si = await stripe.setupIntents.create(
      {
        customer: customer.stripeCustomerId, usage: 'off_session', payment_method_types: ['card'],
        metadata: { [this.regMetaKey(params.kind)]: params.registrationId, clubId: params.clubId },
      },
      { stripeAccount: stripeAccountId },
    );
    if (!si.client_secret) throw new Error('STRIPE_ERROR');
    return { clientSecret: si.client_secret, customerSessionClientSecret: null };
  }

  async chargeRegistrationOffSession(params: {
    clubId: string; userId: string; registrationId: string; kind: 'tournament' | 'event'; amountCents: number; idempotencyKey?: string;
    places: number;
  }): Promise<string> {
    const [club, sc] = await Promise.all([
      prisma.club.findUnique({ where: { id: params.clubId }, select: { stripeAccountId: true } }),
      prisma.clubStripeCustomer.findUnique({ where: { clubId_userId: { clubId: params.clubId, userId: params.userId } } }),
    ]);
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    if (!sc?.defaultPaymentMethodId) throw new Error('NO_CARD_ON_FILE');
    const f = withPlatformFee(params.amountCents, params.places);
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: f.amount, currency: 'eur', customer: sc.stripeCustomerId,
          ...(f.application_fee_amount ? { application_fee_amount: f.application_fee_amount } : {}),
          payment_method: sc.defaultPaymentMethodId, off_session: true, confirm: true,
          metadata: { [this.regMetaKey(params.kind)]: params.registrationId, clubId: params.clubId, ...f.meta },
        },
        { stripeAccount: club.stripeAccountId, ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}) },
      );
      return pi.id;
    } catch (err: any) {
      if (err?.code === 'card_declined' || err?.code === 'authentication_required') throw new Error('CARD_DECLINED');
      throw err;
    }
  }

  /** PaymentIntent d'achat d'offre (abonnement 1re mensualité ou carnet), metadata pour le webhook. */
  async createOfferPaymentIntent(params: {
    clubId: string; userId: string; kind: 'plan' | 'package'; offerId: string; amountCents: number;
    cgvAcceptedAtIso?: string; cgvRevisionId?: string;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);
    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const pi = await stripe.paymentIntents.create(
      {
        amount: params.amountCents, currency: 'eur', customer: customer.stripeCustomerId,
        payment_method_types: ['card'],
        metadata: {
          [params.kind === 'plan' ? 'offerPlanId' : 'offerPackageTemplateId']: params.offerId,
          offerUserId: params.userId,
          clubId: params.clubId,
          ...(params.cgvAcceptedAtIso ? { offerCgvAcceptedAt: params.cgvAcceptedAtIso } : {}),
          ...(params.cgvRevisionId ? { offerCgvRevisionId: params.cgvRevisionId } : {}),
        },
      },
      { stripeAccount: stripeAccountId },
    );
    if (!pi.client_secret) throw new Error('STRIPE_ERROR');
    const customerSessionClientSecret = await this.buildCustomerSession(stripeAccountId, customer.stripeCustomerId);
    return { clientSecret: pi.client_secret, customerSessionClientSecret };
  }

  /**
   * SetupIntent d'enregistrement de carte pour une offre RECONDUITE — aucune réservation en
   * jeu, contrairement à `createSetupIntent`. Un abonnement Stripe prélève tout seul, mois
   * après mois : il lui faut donc une carte gardée d'avance, personne ne sera devant l'écran.
   */
  async createOfferSetupIntent(params: {
    clubId: string; userId: string; planId: string;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);
    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const si = await stripe.setupIntents.create(
      {
        customer: customer.stripeCustomerId,
        usage: 'off_session',
        payment_method_types: ['card'],
        // `offerUserId` sert de filet au webhook : si le joueur ferme l'onglet entre la saisie
        // de sa carte et la souscription, la carte est quand même rattachée à son compte.
        metadata: { offerPlanId: params.planId, offerUserId: params.userId, clubId: params.clubId },
      },
      { stripeAccount: stripeAccountId },
    );
    if (!si.client_secret) throw new Error('STRIPE_ERROR');
    const customerSessionClientSecret = await this.buildCustomerSession(
      stripeAccountId, customer.stripeCustomerId,
    );
    return { clientSecret: si.client_secret, customerSessionClientSecret };
  }

  /**
   * SetupIntent d'enregistrement/remplacement de carte depuis le PROFIL — ni réservation ni
   * offre en jeu, contrairement à `createSetupIntent` et `createOfferSetupIntent`.
   * ⚠️ Ses métadonnées ne portent AUCUNE des clés que lit `setup_intent.succeeded`
   * (`reservationId`, `offerUserId`, `tournamentRegistrationId`, `eventRegistrationId`) :
   * ce filet pose la carte sans repointer les abonnements ni détacher l'ancienne. Ici c'est
   * la route `confirm` → `attachCardFromSetupIntent` qui attache, elle seule fait les 3 gestes.
   */
  async createPaymentMethodSetupIntent(params: {
    clubId: string; userId: string;
  }): Promise<{ clientSecret: string; customerSessionClientSecret: string | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(params.clubId);
    const customer = await this.createOrGetCustomer(params.clubId, params.userId);
    const si = await stripe.setupIntents.create(
      {
        customer: customer.stripeCustomerId,
        usage: 'off_session',
        payment_method_types: ['card'],
        metadata: { profilePaymentMethod: 'true', clubId: params.clubId },
      },
      { stripeAccount: stripeAccountId },
    );
    if (!si.client_secret) throw new Error('STRIPE_ERROR');
    const customerSessionClientSecret = await this.buildCustomerSession(
      stripeAccountId, customer.stripeCustomerId,
    );
    return { clientSecret: si.client_secret, customerSessionClientSecret };
  }

  /**
   * Repointe les abonnements reconduits du joueur sur sa nouvelle carte.
   * ⚠️ `createRecurringSubscription` pose `default_payment_method` SUR la Subscription Stripe :
   * ce pointeur est indépendant de `ClubStripeCustomer.defaultPaymentMethodId` et rien d'autre
   * ne le met à jour. Sans cette resynchronisation, remplacer une carte qui expire laisse
   * l'abonnement prélever sur l'ancienne, en silence — le cas d'usage n°1 de l'écran.
   * ⚠️ Best-effort PAR abonnement : un abonnement annulé chez Stripe ne doit ni faire échouer
   * l'enregistrement de la carte, ni priver les suivants de leur resynchronisation.
   */
  private async syncSubscriptionsPaymentMethod(
    clubId: string, userId: string, paymentMethodId: string, stripeAccountId: string,
  ): Promise<void> {
    const subs = await prisma.subscription.findMany({
      where: {
        clubId, userId,
        billingMode: 'RECURRING',
        status: { in: [...COVERING_STATUSES] },
        stripeSubscriptionId: { not: null },
      },
      select: { stripeSubscriptionId: true },
    });
    for (const s of subs) {
      try {
        await stripe.subscriptions.update(
          s.stripeSubscriptionId!,
          { default_payment_method: paymentMethodId },
          { stripeAccount: stripeAccountId },
        );
      } catch {
        // Volontairement avalé, cf. commentaire ci-dessus.
      }
    }
  }

  /**
   * Rattache au joueur la carte portée par un SetupIntent qu'il vient de confirmer.
   * ⚠️ L'identifiant vient de l'appelant : tout est re-vérifié CHEZ Stripe — le statut, et
   * surtout l'appartenance au client du joueur. Sans ce second contrôle, un membre pourrait
   * faire enregistrer sur son compte la carte d'un autre, et la faire prélever tous les mois.
   * Fait aussi les gestes que « nouvelle carte » implique, DANS L'ORDRE : stocker ses détails,
   * repointer les abonnements reconduits, détacher l'ancienne carte.
   */
  async attachCardFromSetupIntent(clubId: string, userId: string, setupIntentId: string): Promise<void> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    const sc = await prisma.clubStripeCustomer.findUnique({
      where: { clubId_userId: { clubId, userId } },
    });
    if (!sc) throw new Error('CARD_SETUP_INCOMPLETE');
    const ancienne = sc.defaultPaymentMethodId;

    const si = await stripe.setupIntents.retrieve(setupIntentId, {}, { stripeAccount: club.stripeAccountId });
    const pm = typeof si.payment_method === 'string' ? si.payment_method : si.payment_method?.id;
    const cust = typeof si.customer === 'string' ? si.customer : si.customer?.id;
    if (si.status !== 'succeeded' || !pm || cust !== sc.stripeCustomerId) {
      throw new Error('CARD_SETUP_INCOMPLETE');
    }

    // Les détails suivent l'identifiant, TOUJOURS ensemble. ⚠️ `getMyPaymentMethod` ne
    // re-dérive depuis Stripe que quand `cardLast4` est null : laisser ici les détails de
    // l'ancienne carte les afficherait pour toujours à la place de la nouvelle. Stripe muet
    // → on efface (le backfill paresseux les retrouvera), jamais on ne conserve.
    let details: { brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null } | null = null;
    try {
      details = await this.getCardDetails(clubId, pm);
    } catch {
      // Best-effort : ne jamais faire échouer l'enregistrement d'une carte valide.
    }
    await prisma.clubStripeCustomer.update({
      where: { clubId_userId: { clubId, userId } },
      data: {
        defaultPaymentMethodId: pm,
        cardBrand: details?.brand ?? null,
        cardLast4: details?.last4 ?? null,
        cardExpMonth: details?.expMonth ?? null,
        cardExpYear: details?.expYear ?? null,
      },
    });

    await this.syncSubscriptionsPaymentMethod(clubId, userId, pm, club.stripeAccountId);

    // ⚠️ L'ordre est un invariant : DB → abonnements → détachement. Détacher plus tôt
    // laisserait un abonnement pointer sur une carte détachée le temps d'un aller-retour.
    // Même carte re-posée → rien à détacher (on détacherait ce qu'on vient d'enregistrer).
    if (ancienne && ancienne !== pm) {
      try {
        await this.detachCard(clubId, ancienne);
      } catch {
        // Best-effort : carte déjà détachée / erreur transitoire ne bloque pas le remplacement.
      }
    }
  }

  /** Relit un PaymentIntent sur le compte connecté (vérif statut à la confirmation client). */
  async retrievePaymentIntent(id: string, stripeAccountId: string) {
    return stripe.paymentIntents.retrieve(id, {}, { stripeAccount: stripeAccountId });
  }

  async chargeNoShow(params: {
    clubId: string;
    userId: string;
    reservationId: string;
    amountCents: number;
    note?: string;
    createdByUserId?: string;
    /**
     * ⚠️ OBLIGATOIRE — un débit off-session n'a AUCUN geste utilisateur pour le borner :
     * un retry après timeout réseau, ou deux onglets du comptoir, débitaient deux fois la
     * carte du joueur pour de vrai. Même raisonnement que `RefundService.refund` : la clé
     * porte le « déjà débité », donc deux requêtes concurrentes la partagent (Stripe ne
     * charge qu'une fois) et un second débit légitime, postérieur, en a une autre.
     */
    idempotencyKey: string;
  }): Promise<string> {
    const [club, stripeCustomer] = await Promise.all([
      prisma.club.findUnique({ where: { id: params.clubId }, select: { stripeAccountId: true } }),
      prisma.clubStripeCustomer.findUnique({
        where: { clubId_userId: { clubId: params.clubId, userId: params.userId } },
      }),
    ]);

    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    if (!stripeCustomer?.defaultPaymentMethodId) throw new Error('NO_CARD_ON_FILE');

    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: params.amountCents,
          currency: 'eur',
          customer: stripeCustomer.stripeCustomerId,
          payment_method: stripeCustomer.defaultPaymentMethodId,
          off_session: true,
          confirm: true,
          metadata: {
            reservationId: params.reservationId,
            clubId: params.clubId,
            noShow: 'true',
          },
        },
        { stripeAccount: club.stripeAccountId, idempotencyKey: params.idempotencyKey },
      );
      return pi.id;
    } catch (err: any) {
      if (err?.code === 'card_declined' || err?.code === 'authentication_required') {
        throw new Error('CARD_DECLINED');
      }
      throw err;
    }
  }

  /**
   * Délie le compte Stripe connecté du club pour permettre un nouvel onboarding.
   * Garde-fou : refuse tant qu'il reste un paiement ONLINE non totalement remboursé
   * sur une réservation À VENIR (remboursement encore plausible). Les paiements sur
   * réservations passées ne bloquent pas (condition finie qui se purge d'elle-même).
   * Purge les ClubStripeCustomer (cartes liées à l'ancien compte, inutilisables ailleurs)
   * et désactive les 2 réglages de paiement (sinon des réservations seraient bloquées).
   */
  async disconnectAccount(clubId: string): Promise<void> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: { stripeAccountId: true },
    });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');

    const candidates = await prisma.payment.findMany({
      where: {
        clubId,
        method: 'ONLINE',
        stripePaymentIntentId: { not: null },
        reservation: { is: { startTime: { gt: new Date() } } },
      },
      select: { amount: true, refundedAmount: true },
    });
    const pending = candidates.filter((p) => Number(p.amount) > Number(p.refundedAmount)).length;
    if (pending > 0) {
      throw Object.assign(new Error('STRIPE_HAS_PENDING_ONLINE_PAYMENTS'), { count: pending });
    }

    await serializableTx(async (tx) => {
      await tx.club.update({
        where: { id: clubId },
        data: {
          stripeAccountId: null,
          stripeAccountStatus: 'NONE',
          requireOnlinePayment: false,
          requireCardFingerprint: false,
        },
      });
      await tx.clubStripeCustomer.deleteMany({ where: { clubId } });
    });
  }

  /** Détails (marque/4 chiffres/expiration) d'une carte enregistrée, lus sur le compte connecté. */
  async getCardDetails(clubId: string, paymentMethodId: string): Promise<{ brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null } | null> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    const pm = await stripe.paymentMethods.retrieve(paymentMethodId, undefined, { stripeAccount: club.stripeAccountId });
    const card = pm.card;
    if (!card) return null;
    return { brand: card.brand ?? null, last4: card.last4 ?? null, expMonth: card.exp_month ?? null, expYear: card.exp_year ?? null };
  }

  /** Délie une carte du Customer (compte connecté). À appeler avant de nullifier defaultPaymentMethodId. */
  async detachCard(clubId: string, paymentMethodId: string): Promise<void> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    await stripe.paymentMethods.detach(paymentMethodId, undefined, { stripeAccount: club.stripeAccountId });
  }

  /**
   * Produit Stripe d'un plan, sur le compte connecté du club. Depuis l'API 2026-05-27,
   * `price_data` exige un identifiant de produit (le `product_data` en ligne a disparu) :
   * on crée donc le produit sous un id DÉTERMINISTE et on avale le conflit d'existence des
   * souscriptions suivantes, plutôt que d'empiler un produit par abonné sur le compte du club.
   */
  private async ensurePlanProduct(stripeAccountId: string, planId: string, planName: string): Promise<string> {
    const productId = `palova_plan_${planId}`;
    try {
      await stripe.products.create({ id: productId, name: planName }, { stripeAccount: stripeAccountId });
    } catch (err: any) {
      // Cas nominal dès le 2e abonné au même plan. Toute autre erreur remonte.
      if (err?.code !== 'resource_already_exists') throw err;
    }
    return productId;
  }

  /**
   * Crée l'abonnement récurrent sur le compte connecté du club.
   *
   * ⚠️ AUCUN application_fee, volontairement : les offres et abonnements restent sans frais
   * Palova (spec 2026-11-28). Le frais de réservation en ligne ne concerne QUE les paiements à
   * l'unité (`withPlatformFee`) ; ne jamais l'étendre ici.
   */
  async createRecurringSubscription(args: {
    clubId: string; userId: string; planId: string; planName: string;
    priceCents: number; periodMonths: number;
    cancelAt: Date | null; billingCycleAnchor: Date | null;
  }): Promise<{ stripeSubscriptionId: string; currentPeriodEnd: Date | null }> {
    const { stripeAccountId } = await this.assertCanSellOnline(args.clubId);
    const customer = await this.createOrGetCustomer(args.clubId, args.userId);
    if (!customer.defaultPaymentMethodId) throw new Error('PAYMENT_METHOD_REQUIRED');

    const product = await this.ensurePlanProduct(stripeAccountId, args.planId, args.planName);

    const sub = await stripe.subscriptions.create(
      {
        customer: customer.stripeCustomerId,
        default_payment_method: customer.defaultPaymentMethodId,
        items: [{
          price_data: {
            currency: 'eur',
            product,
            unit_amount: args.priceCents,
            recurring: { interval: 'month', interval_count: args.periodMonths },
          },
        }],
        ...(args.cancelAt ? { cancel_at: Math.floor(args.cancelAt.getTime() / 1000) } : {}),
        ...(args.billingCycleAnchor
          ? {
              billing_cycle_anchor: Math.floor(args.billingCycleAnchor.getTime() / 1000),
              proration_behavior: 'create_prorations' as const,
            }
          : {}),
        metadata: { clubId: args.clubId, userId: args.userId, planId: args.planId },
      },
      { stripeAccount: stripeAccountId },
    );

    return { stripeSubscriptionId: sub.id, currentPeriodEnd: currentPeriodEndOf(sub) };
  }

  /** Propage (ou retire) l'arrêt programmé sur l'abonnement Stripe. */
  async setSubscriptionCancelAt(clubId: string, stripeSubscriptionId: string, cancelAt: Date | null): Promise<void> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { stripeAccountId: true } });
    if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
    await stripe.subscriptions.update(
      stripeSubscriptionId,
      { cancel_at: cancelAt ? Math.floor(cancelAt.getTime() / 1000) : null },
      { stripeAccount: club.stripeAccountId },
    );
  }

  async refundPaymentIntent(params: {
    stripeAccountId: string;
    paymentIntentId: string;
    amountCents: number;
  }): Promise<void> {
    await stripe.refunds.create(
      { payment_intent: params.paymentIntentId, amount: params.amountCents },
      { stripeAccount: params.stripeAccountId },
    );
  }
}
