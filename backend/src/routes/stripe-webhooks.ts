import { Router, Request, Response } from 'express';
import { stripe } from '../db/stripe';
import { prisma } from '../db/prisma';
import { ReservationService } from '../services/reservation/reservation.service';
import { TournamentService } from '../services/tournament/tournament.service';
import { EventService } from '../services/event/event.service';
import { OfferService, OfferIntentMeta } from '../services/caisse/offer.service';
import { SubscriptionBillingService } from '../services/subscription/subscriptionBilling.service';
import { OpenMatchService, ParticipantPaymentGoneError } from '../services/match/openMatch.service';
import { reportError } from '../observability/reportError';
import { feeOfIntent } from '../services/caisse/platformFee';

const router = Router();

/**
 * Forme d'une facture Stripe telle qu'elle nous parvient. Depuis l'API 2026-05-27, NI la
 * souscription NI le PaymentIntent ne vivent au premier niveau : la souscription est sous
 * `parent.subscription_details`, le PaymentIntent sous `payments.data[].payment`. Les champs
 * plats restent déclarés en repli — un compte encore épinglé à une version antérieure de
 * l'API continue de les envoyer.
 */
interface StripeInvoiceish {
  id?: string;
  amount_paid?: number;
  parent?: { subscription_details?: { subscription?: string | { id?: string } } | null } | null;
  payments?: { data?: Array<{ payment?: { payment_intent?: string | { id?: string } } }> };
  lines?: { data?: Array<{ period?: { end?: number } }> };
  subscription?: string | { id?: string } | null;   // repli (API < 2025-03-31)
  payment_intent?: string | { id?: string } | null; // repli (API < 2025-03-31)
}

/** Stripe renvoie soit l'id, soit l'objet développé : les deux mènent au même identifiant. */
function idOf(v: string | { id?: string } | null | undefined): string | null {
  if (typeof v === 'string') return v;
  return v?.id ?? null;
}

function invoiceSubscriptionId(inv: StripeInvoiceish): string | null {
  return idOf(inv.parent?.subscription_details?.subscription) ?? idOf(inv.subscription);
}

/**
 * Référence de paiement servant de clé d'idempotence. À défaut de PaymentIntent lisible
 * (la liste `payments` est « incluable » et peut manquer), on retombe sur l'id de la FACTURE :
 * il est tout aussi stable d'un rejeu à l'autre, et mieux vaut une clé imparfaite qu'un
 * encaissement rejoué en double ou, pire, perdu.
 */
function invoicePaymentRef(inv: StripeInvoiceish): string | null {
  for (const p of inv.payments?.data ?? []) {
    const pi = idOf(p.payment?.payment_intent);
    if (pi) return pi;
  }
  return idOf(inv.payment_intent) ?? inv.id ?? null;
}

/**
 * Fin de la période couverte : la borne la PLUS LOINTAINE parmi les lignes. Une facture de
 * saison en porte plusieurs (prorata jusqu'à l'ancrage, puis période pleine) et c'est bien
 * jusqu'au bout que l'abonné a payé.
 */
function invoicePeriodEnd(inv: StripeInvoiceish): Date | null {
  const ends = (inv.lines?.data ?? []).map((l) => l.period?.end).filter((e): e is number => typeof e === 'number');
  return ends.length ? new Date(Math.max(...ends) * 1000) : null;
}

// Un « code métier » connu (OFFER_NOT_FOUND, SLOT_NO_LONGER_AVAILABLE, VALIDATION_ERROR…,
// en UPPER_SNAKE_CASE) est un résultat TERMINAL : rejouer le webhook n'y changerait rien → 200.
// Toute AUTRE erreur (Prisma infra, conflit de sérialisation épuisé, bug, inattendu) → 500 pour
// que Stripe REJOUE — sinon un paiement débité mais non fulfillé serait perdu à jamais.
function isTerminalBusinessError(e: unknown): boolean {
  return e instanceof Error && /^[A-Z][A-Z0-9_]{2,}$/.test(e.message);
}

router.post('/', async (req: Request, res: Response) => {
  const reservationService = new ReservationService();
  const sig = req.headers['stripe-signature'] as string;

  if (!sig) return void res.status(400).json({ error: 'Missing stripe-signature' });

  // Échec FERMÉ si le secret manque. `??` ne se déclenchait que sur `undefined`, jamais sur
  // la chaîne VIDE que docker-compose substitue quand la variable est absente de .env.prod —
  // et `constructEvent` signe alors avec une clé vide, que n'importe qui peut reproduire :
  // tout événement forgé était accepté. Même piège que dans db/stripe.ts, qui s'en défend
  // déjà avec `||`. Ici il ne suffit pas de remplacer l'opérateur : il faut refuser.
  const secret = process.env.STRIPE_WEBHOOK_SECRET || '';
  if (!secret) {
    reportError(new Error('STRIPE_WEBHOOK_SECRET absent : webhook Stripe refusé'), {
      source: 'stripe-webhooks',
    });
    return void res.status(500).json({ error: 'WEBHOOK_NOT_CONFIGURED' });
  }

  let event: ReturnType<typeof stripe.webhooks.constructEvent>;
  try {
    event = stripe.webhooks.constructEvent(req.body as Buffer, sig, secret);
  } catch {
    return void res.status(400).json({ error: 'Invalid webhook signature' });
  }

  try {
    switch (event.type) {
      case 'account.updated': {
        const account = event.data.object as {
          id: string;
          charges_enabled: boolean;
          details_submitted: boolean;
        };
        const status = account.charges_enabled ? 'ACTIVE'
          : account.details_submitted ? 'RESTRICTED'
          : 'PENDING';
        const club = await prisma.club.findFirst({ where: { stripeAccountId: account.id } });
        if (club) {
          await prisma.club.update({
            where: { id: club.id },
            data: { stripeAccountStatus: status as any },
          });
        }
        break;
      }

      case 'payment_intent.succeeded': {
        const pi = event.data.object as {
          id: string;
          metadata: Record<string, string>;
          payment_method: string | null;
          amount: number;
        };

        // Les services de fulfillment sont idempotents (retour normal si déjà traité) ; une
        // erreur qui remonte ici est donc soit terminale (→200), soit transitoire (→500),
        // triée par le catch de sortie. Plus de catch qui avale : un échec transitoire doit
        // faire rejouer Stripe.
        if (pi.metadata?.offerPlanId || pi.metadata?.offerPackageTemplateId) {
          await new OfferService().fulfillPaidIntent(pi.metadata as OfferIntentMeta, pi.id, pi.amount);
          break;
        }

        if (pi.metadata?.tournamentRegistrationId) {
          await new TournamentService().confirmRegistrationPayment(pi.metadata.tournamentRegistrationId, { stripePaymentIntentId: pi.id, platformFeeCents: feeOfIntent(pi) });
          break;
        }
        if (pi.metadata?.eventRegistrationId) {
          await new EventService().confirmRegistrationPayment(pi.metadata.eventRegistrationId, { stripePaymentIntentId: pi.id, platformFeeCents: feeOfIntent(pi) });
          break;
        }

        // ⚠️ AVANT le repli `reservationId` : l'intent d'un participant porte les DEUX clés.
        // Sans cet ordre, le règlement d'un joueur qui rejoint tomberait dans le chemin du
        // checkout, qui l'ignore silencieusement (la réservation est CONFIRMED, pas PENDING) —
        // le joueur serait débité sans jamais apparaître comme payé.
        if (pi.metadata?.participantId) {
          try {
            await new OpenMatchService().confirmParticipantPayment(pi.metadata.participantId, {
              stripePaymentIntentId: pi.id,
              stripePaymentMethodId: pi.payment_method ?? undefined,
              platformFeeCents: feeOfIntent(pi),
            });
          } catch (err) {
            // ⚠️ DÉCISION (contrairement au traitement générique ci-dessous, et à dessein
            // différente d'`onInvoicePaid`) : `participantId` n'entre dans les métadonnées du
            // PaymentIntent QUE pour une ligne `ReservationParticipant` déjà committée —
            // `stripe.service.ts::createPaymentIntent` le reçoit en PARAMÈTRE, il ne le génère
            // jamais à l'avance. Donc « introuvable » ici ne peut JAMAIS signifier « pas encore
            // visible » (le cas qui justifie de faire rejouer Stripe côté `onInvoicePaid`) : ça
            // signifie que le joueur a QUITTÉ la partie entre le paiement et l'arrivée du webhook
            // (`removeOpenMatchPlayer` supprime la ligne sans condition). Cette ligne ne
            // reviendra jamais : rejouer le webhook pendant ~3 jours ne peut RIEN récupérer,
            // seulement empiler du bruit d'alerte. Même principe que « le
            // départ ne doit jamais échouer sur un remboursement » (design confirmation paiement,
            // décision 5) appliqué à l'envers : un webhook en retard sur un départ déjà acquis ne
            // doit pas non plus s'acharner. On journalise (quelqu'un doit rapprocher à la main la
            // charge Stripe désormais orpheline, cf. Task 18/spec « remboursement en échec ») et
            // on répond 200 pour que Stripe arrête. Toute AUTRE erreur (infra, Prisma…) reste
            // transitoire et retombe dans le traitement générique ci-dessous → 500 → retry.
            // ⚠️ `instanceof`, jamais une regex sur `.message` : le message reste de la prose FR,
            // reformulable sans que TypeScript s'en aperçoive — le type, lui, est vérifié à la
            // compilation des deux côtés (throw ici, catch côté service).
            if (err instanceof ParticipantPaymentGoneError) {
              reportError(err, {
                source: 'stripe-webhook',
                eventType: event.type,
                stripePaymentIntentId: pi.id,
                amountCents: pi.amount,
                note: 'participant supprimé (départ) avant confirmation webhook — charge Stripe orpheline à rapprocher à la main',
              });
              break;
            }
            throw err;
          }
          break;
        }

        const reservationId = pi.metadata?.reservationId;
        if (!reservationId) break;
        const reservation = await prisma.reservation.findUnique({ where: { id: reservationId } });
        if (!reservation || reservation.status !== 'PENDING' || !reservation.userId) break;
        await reservationService.confirmReservation(reservation.id, reservation.userId, {
          stripePaymentIntentId: pi.id,
        });
        break;
      }

      case 'setup_intent.succeeded': {
        const si = event.data.object as {
          id: string;
          metadata: Record<string, string>;
          payment_method: string | null;
        };
        if (!si.payment_method) break;
        const clubId = si.metadata?.clubId;

        if (si.metadata?.tournamentRegistrationId && clubId) {
          const reg = await prisma.tournamentRegistration.findUnique({ where: { id: si.metadata.tournamentRegistrationId }, select: { captainUserId: true } });
          if (reg) await prisma.clubStripeCustomer.updateMany({ where: { clubId, userId: reg.captainUserId, defaultPaymentMethodId: null }, data: { defaultPaymentMethodId: si.payment_method } });
          break;
        }
        // Carte posée en vue d'un abonnement reconduit : `offerUserId` porte directement le
        // joueur (aucune inscription à relire). Filet si l'onglet se ferme entre la saisie de
        // la carte et la souscription — sinon la carte serait enregistrée chez Stripe sans
        // que Palova la connaisse, et l'abonnement échouerait faute de moyen de paiement.
        if (si.metadata?.offerUserId && clubId) {
          await prisma.clubStripeCustomer.updateMany({
            where: { clubId, userId: si.metadata.offerUserId, defaultPaymentMethodId: null },
            data: { defaultPaymentMethodId: si.payment_method },
          });
          break;
        }
        if (si.metadata?.eventRegistrationId && clubId) {
          const reg = await prisma.eventRegistration.findUnique({ where: { id: si.metadata.eventRegistrationId }, select: { userId: true } });
          if (reg) await prisma.clubStripeCustomer.updateMany({ where: { clubId, userId: reg.userId, defaultPaymentMethodId: null }, data: { defaultPaymentMethodId: si.payment_method } });
          break;
        }

        if (!si.metadata?.reservationId) break;
        const reservation = await prisma.reservation.findUnique({
          where: { id: si.metadata.reservationId },
          select: { userId: true, resource: { select: { clubId: true } } },
        });
        if (!reservation?.userId) break;
        await prisma.clubStripeCustomer.updateMany({
          where: {
            clubId: (reservation.resource as any)?.clubId,
            userId: reservation.userId,
            defaultPaymentMethodId: null,
          },
          data: { defaultPaymentMethodId: si.payment_method },
        });
        break;
      }

      case 'invoice.paid': {
        const inv = event.data.object as StripeInvoiceish;
        const subscriptionId = invoiceSubscriptionId(inv);
        const paymentRef = invoicePaymentRef(inv);
        // Facture hors abonnement (vente ponctuelle facturée) : rien à prolonger ici.
        if (!subscriptionId || !paymentRef) break;
        await new SubscriptionBillingService().onInvoicePaid({
          stripeSubscriptionId: subscriptionId,
          paymentIntentId: paymentRef,
          amountCents: inv.amount_paid ?? 0,
          // Sans borne lisible, on n'invente pas une prolongation : la période courante est
          // conservée et la facture suivante (ou le rattrapage manuel) tranchera.
          periodEnd: invoicePeriodEnd(inv) ?? new Date(),
        });
        break;
      }

      case 'invoice.payment_failed': {
        const subscriptionId = invoiceSubscriptionId(event.data.object as StripeInvoiceish);
        if (subscriptionId) await new SubscriptionBillingService().onInvoiceFailed(subscriptionId);
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object as { id: string };
        await new SubscriptionBillingService().onStripeSubscriptionDeleted(sub.id);
        break;
      }

      default:
        break;
    }
  } catch (err) {
    if (isTerminalBusinessError(err)) {
      console.warn('[stripe-webhook] résultat terminal, pas de retry', event.type, (err as Error).message);
    } else {
      // Erreur transitoire/inattendue : renvoyer un non-2xx pour que Stripe REJOUE l'événement
      // (sinon un paiement débité mais non fulfillé serait définitivement perdu).
      reportError(err, { source: 'stripe-webhook', eventType: event.type });
      return void res.status(500).json({ error: 'Webhook handler failed' });
    }
  }

  res.json({ received: true });
});

export default router;
