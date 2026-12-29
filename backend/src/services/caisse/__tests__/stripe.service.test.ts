import { StripeService } from '../stripe.service';

jest.mock('../../../db/prisma', () => {
  const prisma: Record<string, any> = {
    club: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: { findUnique: jest.fn() },
    clubStripeCustomer: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    payment: { findMany: jest.fn() },
    subscription: { findMany: jest.fn(), count: jest.fn() },
    // Exécute le callback de transaction avec `prisma` comme `tx`.
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return { prisma };
});

jest.mock('../../../db/stripe', () => ({
  stripe: {
    accounts: {
      create: jest.fn(),
      retrieve: jest.fn(),
      createLoginLink: jest.fn(),
    },
    accountLinks: { create: jest.fn() },
    customers: { create: jest.fn() },
    customerSessions: { create: jest.fn() },
    paymentIntents: { create: jest.fn(), retrieve: jest.fn() },
    setupIntents:   { create: jest.fn(), retrieve: jest.fn() },
    refunds:        { create: jest.fn() },
    paymentMethods: { retrieve: jest.fn(), detach: jest.fn() },
    products:       { create: jest.fn() },
    subscriptions:  { create: jest.fn(), update: jest.fn(), cancel: jest.fn() },
  },
}));

import { prisma } from '../../../db/prisma';
import { stripe } from '../../../db/stripe';

const mockClub = (overrides = {}) => ({
  id: 'club-1',
  stripeAccountId: null,
  stripeAccountStatus: 'NONE',
  // Socle légal minimal (assertCanSellOnline, Lot A) : complet par défaut — un test qui
  // veut vérifier LEGAL_INFO_INCOMPLETE l'efface explicitement dans ses overrides.
  legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '12345678900012',
  legalRepresentative: 'Camille Dupont', legalEmail: 'contact@arena.fr',
  legalPhone: '0100000000', mediatorName: 'CM2C',
  ...overrides,
});

beforeEach(() => jest.clearAllMocks());

const svc = new StripeService();

describe('createConnectedAccount', () => {
  it('crée un nouveau compte si stripeAccountId absent', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub());
    (stripe.accounts.create as jest.Mock).mockResolvedValue({ id: 'acct_new' });
    (prisma.club.update as jest.Mock).mockResolvedValue({});
    (stripe.accountLinks.create as jest.Mock).mockResolvedValue({ url: 'https://connect.stripe.com/xxx' });

    const url = await svc.createConnectedAccount('club-1', 'https://r.fr', 'https://ret.fr');

    // Compte « Standard » : le club paie Stripe lui-même, Stripe porte les pertes → 0 € pour Palova.
    const args = (stripe.accounts.create as jest.Mock).mock.calls[0][0];
    expect(args.type).toBeUndefined();
    expect(args.controller).toEqual({
      fees: { payer: 'account' }, losses: { payments: 'stripe' },
      stripe_dashboard: { type: 'full' }, requirement_collection: 'stripe',
    });
    expect(prisma.club.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ stripeAccountId: 'acct_new', stripeAccountStatus: 'PENDING' }),
    }));
    expect(url).toBe('https://connect.stripe.com/xxx');
  });

  it('réutilise le compte existant si stripeAccountId déjà présent', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_existing' }));
    (stripe.accountLinks.create as jest.Mock).mockResolvedValue({ url: 'https://connect.stripe.com/yyy' });

    const url = await svc.createConnectedAccount('club-1', 'https://r.fr', 'https://ret.fr');

    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(url).toBe('https://connect.stripe.com/yyy');
  });
});

describe('syncAccountStatus', () => {
  it('met stripeAccountStatus=ACTIVE si charges_enabled=true', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1' }));
    (stripe.accounts.retrieve as jest.Mock).mockResolvedValue({ charges_enabled: true, details_submitted: true });
    (prisma.club.update as jest.Mock).mockResolvedValue({});

    const status = await svc.syncAccountStatus('club-1');
    expect(status).toBe('ACTIVE');
    expect(prisma.club.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { stripeAccountStatus: 'ACTIVE' },
    }));
  });

  it('met stripeAccountStatus=RESTRICTED si details_submitted mais charges_enabled=false', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1' }));
    (stripe.accounts.retrieve as jest.Mock).mockResolvedValue({ charges_enabled: false, details_submitted: true });
    (prisma.club.update as jest.Mock).mockResolvedValue({});

    const status = await svc.syncAccountStatus('club-1');
    expect(status).toBe('RESTRICTED');
  });

  it('met stripeAccountStatus=PENDING si onboarding incomplet', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1' }));
    (stripe.accounts.retrieve as jest.Mock).mockResolvedValue({ charges_enabled: false, details_submitted: false });
    (prisma.club.update as jest.Mock).mockResolvedValue({});

    const status = await svc.syncAccountStatus('club-1');
    expect(status).toBe('PENDING');
  });

  it('lève STRIPE_NOT_CONFIGURED si pas de stripeAccountId', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub());
    await expect(svc.syncAccountStatus('club-1')).rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });
});

describe('createLoginLink', () => {
  it("compte Standard : renvoie le tableau de bord Stripe complet, sans lien de connexion", async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' }));
    (stripe.accounts.retrieve as jest.Mock).mockResolvedValue({ controller: { stripe_dashboard: { type: 'full' } } });
    (stripe.accounts.createLoginLink as jest.Mock).mockClear();
    expect(await svc.createLoginLink('club-1')).toBe('https://dashboard.stripe.com/');
    expect(stripe.accounts.createLoginLink).not.toHaveBeenCalled();
  });

  it("ancien compte Express : retourne le lien du tableau de bord Express", async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' }));
    (stripe.accounts.retrieve as jest.Mock).mockResolvedValue({ type: 'express' });
    (stripe.accounts.createLoginLink as jest.Mock).mockResolvedValue({ url: 'https://dashboard.stripe.com/xxx' });

    const url = await svc.createLoginLink('club-1');
    expect(url).toBe('https://dashboard.stripe.com/xxx');
  });
});

describe('createOrGetCustomer', () => {
  it('crée un nouveau Customer Stripe si absent en base', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ email: 'j@test.fr' });
    (stripe.customers.create as jest.Mock).mockResolvedValue({ id: 'cus_new' });
    (prisma.clubStripeCustomer.create as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_new', defaultPaymentMethodId: null,
    });

    const result = await svc.createOrGetCustomer('club-1', 'user-1');

    expect(stripe.customers.create).toHaveBeenCalledWith(
      { email: 'j@test.fr' },
      { stripeAccount: 'acct_1' },
    );
    expect(result.stripeCustomerId).toBe('cus_new');
  });

  it('retourne le Customer existant sans appel Stripe', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_existing', defaultPaymentMethodId: 'pm_xxx',
    });

    const result = await svc.createOrGetCustomer('club-1', 'user-1');

    expect(stripe.customers.create).not.toHaveBeenCalled();
    expect(result.stripeCustomerId).toBe('cus_existing');
  });
});

describe('createPaymentIntent', () => {
  it('crée un PaymentIntent sur le compte connecté', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_secret_xxx' });

    const result = await svc.createPaymentIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1', amountCents: 2500, places: 1,
    });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 2500,
        currency: 'eur',
        customer: 'cus_1',
        setup_future_usage: 'off_session',
        payment_method_types: ['card'],
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.clientSecret).toBe('pi_secret_xxx');
    // Interrupteur éteint (défaut) : aucun frais Palova.
    const payload = (stripe.paymentIntents.create as jest.Mock).mock.calls[0][0];
    expect(payload.application_fee_amount).toBeUndefined();
    expect(payload.metadata.platformFeeCents).toBeUndefined();
    expect(result.platformFeeCents).toBe(0);
  });

  describe('frais de réservation en ligne allumé', () => {
    const saved = process.env.PLATFORM_FEE_ENABLED;
    beforeEach(() => {
      process.env.PLATFORM_FEE_ENABLED = '1';
      (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
        id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
      });
      (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
        stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
      }));
      (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_secret_xxx' });
    });
    afterEach(() => { process.env.PLATFORM_FEE_ENABLED = saved; });

    it('terrain entier 4 places : prix + 0,40 €, retenu par Stripe pour Palova', async () => {
      const result = await svc.createPaymentIntent({
        clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1', amountCents: 4000, places: 4,
      });
      const payload = (stripe.paymentIntents.create as jest.Mock).mock.calls[0][0];
      expect(payload.amount).toBe(4040);
      expect(payload.application_fee_amount).toBe(40);
      expect(payload.metadata).toEqual(expect.objectContaining({
        clubAmountCents: '4000', platformFeeCents: '40', places: '4',
      }));
      expect(result).toEqual(expect.objectContaining({ platformFeeCents: 40, totalCents: 4040 }));
    });

    it('inscription tournoi : 2 places', async () => {
      await svc.createRegistrationPaymentIntent({
        clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1', kind: 'tournament', amountCents: 2000, places: 2,
      });
      const payload = (stripe.paymentIntents.create as jest.Mock).mock.calls[0][0];
      expect(payload.amount).toBe(2020);
      expect(payload.application_fee_amount).toBe(20);
    });

    it('offre (abonnement / carnet) : jamais de frais', async () => {
      await svc.createOfferPaymentIntent({
        clubId: 'club-1', userId: 'user-1', kind: 'package', offerId: 'o-1', amountCents: 5000,
      });
      const payload = (stripe.paymentIntents.create as jest.Mock).mock.calls[0][0];
      expect(payload.amount).toBe(5000);
      expect(payload.application_fee_amount).toBeUndefined();
    });
  });

  it('lève STRIPE_NOT_CONFIGURED si status !== ACTIVE', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'PENDING',
    });
    await expect(svc.createPaymentIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'r-1', amountCents: 1000, places: 1,
    })).rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });

  it('crée une CustomerSession (redisplay + filtres) et renvoie son client_secret', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_secret_xxx' });
    (stripe.customerSessions.create as jest.Mock).mockResolvedValue({ client_secret: 'cuss_secret' });

    const result = await svc.createPaymentIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1', amountCents: 2500, places: 1,
    });

    expect(stripe.customerSessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        components: expect.objectContaining({
          payment_element: expect.objectContaining({
            enabled: true,
            features: expect.objectContaining({
              payment_method_redisplay: 'enabled',
              payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
            }),
          }),
        }),
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.clientSecret).toBe('pi_secret_xxx');
    expect(result.customerSessionClientSecret).toBe('cuss_secret');
  });

  it('renvoie customerSessionClientSecret=null si customerSessions.create échoue (paiement non bloqué)', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_secret_xxx' });
    (stripe.customerSessions.create as jest.Mock).mockRejectedValue(new Error('stripe down'));

    const result = await svc.createPaymentIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1', amountCents: 2500, places: 1,
    });

    expect(result.clientSecret).toBe('pi_secret_xxx');
    expect(result.customerSessionClientSecret).toBeNull();
  });

  it('lève LEGAL_INFO_INCOMPLETE si Stripe est ACTIVE mais le socle légal du club est incomplet', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    });
    await expect(svc.createPaymentIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'r-1', amountCents: 1000, places: 1,
    })).rejects.toThrow('LEGAL_INFO_INCOMPLETE');
  });
});

describe('createSetupIntent', () => {
  it('crée un SetupIntent off_session sur le compte connecté', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.setupIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'seti_secret_yyy' });

    const result = await svc.createSetupIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1',
    });

    expect(stripe.setupIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_1', usage: 'off_session' }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.clientSecret).toBe('seti_secret_yyy');
  });

  it('ne crée PAS de CustomerSession et renvoie customerSessionClientSecret=null', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.setupIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'seti_secret_yyy' });

    const result = await svc.createSetupIntent({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1',
    });

    expect(stripe.customerSessions.create).not.toHaveBeenCalled();
    expect(result.customerSessionClientSecret).toBeNull();
  });
});

describe('chargeNoShow', () => {
  it('crée un PaymentIntent off_session confirmé et retourne son id', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1',
      defaultPaymentMethodId: 'pm_saved',
    });
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ id: 'pi_noshow_123' });

    const piId = await svc.chargeNoShow({
      clubId: 'club-1', userId: 'user-1', reservationId: 'resa-1',
      amountCents: 2500, createdByUserId: 'admin-1',
      idempotencyKey: 'noshow:resa-1:0:2500',
    });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 2500, currency: 'eur', off_session: true, confirm: true,
        payment_method: 'pm_saved',
      }),
      // ⚠️ La clé d'idempotence est le SEUL rempart contre un double débit off-session
      // (retry après timeout, deux onglets du comptoir) : elle doit atteindre Stripe.
      { stripeAccount: 'acct_1', idempotencyKey: 'noshow:resa-1:0:2500' },
    );
    expect(piId).toBe('pi_noshow_123');
  });

  it('lève NO_CARD_ON_FILE si pas de defaultPaymentMethodId', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });

    await expect(svc.chargeNoShow({
      clubId: 'club-1', userId: 'user-1', reservationId: 'r-1', amountCents: 1000,
      idempotencyKey: 'k',
    })).rejects.toThrow('NO_CARD_ON_FILE');
  });

  it('lève NO_CARD_ON_FILE si pas de ClubStripeCustomer', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(svc.chargeNoShow({
      clubId: 'club-1', userId: 'user-1', reservationId: 'r-1', amountCents: 1000,
      idempotencyKey: 'k',
    })).rejects.toThrow('NO_CARD_ON_FILE');
  });

  it('lève CARD_DECLINED si Stripe renvoie card_declined', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    const stripeErr = Object.assign(new Error('card declined'), { code: 'card_declined' });
    (stripe.paymentIntents.create as jest.Mock).mockRejectedValue(stripeErr);

    await expect(svc.chargeNoShow({
      clubId: 'club-1', userId: 'user-1', reservationId: 'r-1', amountCents: 1000,
      idempotencyKey: 'k',
    })).rejects.toThrow('CARD_DECLINED');
  });
});

describe('createRegistrationPaymentIntent', () => {
  it('crée un PaymentIntent avec tournamentRegistrationId dans les metadata', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_reg_secret' });

    const result = await svc.createRegistrationPaymentIntent({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'tournament', amountCents: 2000, places: 2,
    });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 2000,
        currency: 'eur',
        customer: 'cus_1',
        setup_future_usage: 'off_session',
        payment_method_types: ['card'],
        metadata: expect.objectContaining({ tournamentRegistrationId: 'reg-1', clubId: 'club-1' }),
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.clientSecret).toBe('pi_reg_secret');
  });

  it('lève STRIPE_NOT_CONFIGURED si status !== ACTIVE', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'PENDING',
    });
    await expect(svc.createRegistrationPaymentIntent({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'tournament', amountCents: 1000, places: 2,
    })).rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });

  it('crée une CustomerSession et renvoie son client_secret', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_reg_secret' });
    (stripe.customerSessions.create as jest.Mock).mockResolvedValue({ client_secret: 'cuss_reg' });

    const result = await svc.createRegistrationPaymentIntent({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'tournament', amountCents: 2000, places: 2,
    });

    expect(stripe.customerSessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        components: expect.objectContaining({
          payment_element: expect.objectContaining({
            enabled: true,
            features: expect.objectContaining({
              payment_method_redisplay: 'enabled',
              payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
            }),
          }),
        }),
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.customerSessionClientSecret).toBe('cuss_reg');
  });
});

describe('createRegistrationSetupIntent', () => {
  it('crée un SetupIntent avec eventRegistrationId dans les metadata', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.setupIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'seti_reg_secret' });

    const result = await svc.createRegistrationSetupIntent({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-event-1', kind: 'event',
    });

    expect(stripe.setupIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        usage: 'off_session',
        metadata: expect.objectContaining({ eventRegistrationId: 'reg-event-1', clubId: 'club-1' }),
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(result.clientSecret).toBe('seti_reg_secret');
  });

  it('ne crée PAS de CustomerSession et renvoie customerSessionClientSecret=null', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.setupIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'seti_reg_secret' });

    const result = await svc.createRegistrationSetupIntent({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-event-1', kind: 'event',
    });

    expect(stripe.customerSessions.create).not.toHaveBeenCalled();
    expect(result.customerSessionClientSecret).toBeNull();
  });
});

describe('chargeRegistrationOffSession', () => {
  it('retourne le piId en cas de succès', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ id: 'pi_reg_charge_1' });

    const piId = await svc.chargeRegistrationOffSession({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'tournament', amountCents: 3000, places: 2,
    });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 3000, currency: 'eur', off_session: true, confirm: true,
        payment_method: 'pm_saved',
        metadata: expect.objectContaining({ tournamentRegistrationId: 'reg-1' }),
      }),
      { stripeAccount: 'acct_1' },
    );
    expect(piId).toBe('pi_reg_charge_1');
  });

  it('lève CARD_DECLINED si Stripe renvoie card_declined (kind=event)', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    const stripeErr = Object.assign(new Error('card declined'), { code: 'card_declined' });
    (stripe.paymentIntents.create as jest.Mock).mockRejectedValue(stripeErr);

    await expect(svc.chargeRegistrationOffSession({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-event-1',
      kind: 'event', amountCents: 1500, places: 1,
    })).rejects.toThrow('CARD_DECLINED');
  });

  it('lève NO_CARD_ON_FILE si pas de defaultPaymentMethodId', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });

    await expect(svc.chargeRegistrationOffSession({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'event', amountCents: 1000, places: 1,
    })).rejects.toThrow('NO_CARD_ON_FILE');
  });

  it('transmet idempotencyKey dans les options Stripe quand fournie', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_saved',
    });
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ id: 'pi_idem' });

    await svc.chargeRegistrationOffSession({
      clubId: 'club-1', userId: 'user-1', registrationId: 'reg-1',
      kind: 'tournament', amountCents: 3000, places: 2, idempotencyKey: 'reg-charge-reg-1',
    });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ stripeAccount: 'acct_1', idempotencyKey: 'reg-charge-reg-1' }),
    );
  });
});

describe('refundPaymentIntent', () => {
  it('appelle stripe.refunds.create sur le compte connecté', async () => {
    (stripe.refunds.create as jest.Mock).mockResolvedValue({ id: 'ref_1' });

    await svc.refundPaymentIntent({
      stripeAccountId: 'acct_1', paymentIntentId: 'pi_1', amountCents: 500,
    });

    expect(stripe.refunds.create).toHaveBeenCalledWith(
      { payment_intent: 'pi_1', amount: 500 },
      { stripeAccount: 'acct_1' },
    );
  });
});

describe('disconnectAccount', () => {
  it('délie le compte, reset les flags et purge les ClubStripeCustomer', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1' }));
    (prisma.payment.findMany as jest.Mock).mockResolvedValue([]); // aucun paiement en attente
    (prisma.club.update as jest.Mock).mockResolvedValue({});
    (prisma.clubStripeCustomer.deleteMany as jest.Mock).mockResolvedValue({ count: 3 });

    await svc.disconnectAccount('club-1');

    expect(prisma.club.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'club-1' },
      data: {
        stripeAccountId: null,
        stripeAccountStatus: 'NONE',
        requireOnlinePayment: false,
        requireCardFingerprint: false,
      },
    }));
    expect(prisma.clubStripeCustomer.deleteMany).toHaveBeenCalledWith({ where: { clubId: 'club-1' } });
  });

  it('bloque (STRIPE_HAS_PENDING_ONLINE_PAYMENTS + count) si un paiement ONLINE non remboursé reste sur une réservation à venir', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1' }));
    (prisma.payment.findMany as jest.Mock).mockResolvedValue([
      { amount: 25, refundedAmount: 25 },  // entièrement remboursé → ne compte pas
      { amount: 25, refundedAmount: 0 },   // remboursable → compte
    ]);

    await expect(svc.disconnectAccount('club-1')).rejects.toMatchObject({
      message: 'STRIPE_HAS_PENDING_ONLINE_PAYMENTS',
      count: 1,
    });
    expect(prisma.club.update).not.toHaveBeenCalled();
    expect(prisma.clubStripeCustomer.deleteMany).not.toHaveBeenCalled();
  });

  it('lève STRIPE_NOT_CONFIGURED si aucun compte lié', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub()); // stripeAccountId null
    await expect(svc.disconnectAccount('club-1')).rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });
});

describe('getCardDetails', () => {
  it('retourne brand/last4/exp depuis le PaymentMethod du compte connecté', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (stripe.paymentMethods.retrieve as jest.Mock).mockResolvedValue({
      card: { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2027 },
    });
    const res = await new StripeService().getCardDetails('club-1', 'pm_123');
    expect(res).toEqual({ brand: 'visa', last4: '4242', expMonth: 4, expYear: 2027 });
    expect(stripe.paymentMethods.retrieve).toHaveBeenCalledWith('pm_123', undefined, { stripeAccount: 'acct_1' });
  });

  it('lève STRIPE_NOT_CONFIGURED si le club n a pas de compte', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: null });
    await expect(new StripeService().getCardDetails('club-1', 'pm_123')).rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });
});

describe('createOfferPaymentIntent', () => {
  it('pose la metadata offerPlanId/offerUserId et la CustomerSession', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_offer_secret' });
    (stripe.customerSessions.create as jest.Mock).mockResolvedValue({ client_secret: 'cuss_offer' });

    const r = await svc.createOfferPaymentIntent({ clubId: 'c1', userId: 'u1', kind: 'plan', offerId: 'pl1', amountCents: 3900 });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 3900, metadata: { offerPlanId: 'pl1', offerUserId: 'u1', clubId: 'c1' } }),
      { stripeAccount: 'acct_1' },
    );
    expect(r.clientSecret).toBe('pi_offer_secret');
    expect(r.customerSessionClientSecret).toBe('cuss_offer');
  });

  it('kind=package → metadata offerPackageTemplateId', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_offer_secret' });

    await svc.createOfferPaymentIntent({ clubId: 'c1', userId: 'u1', kind: 'package', offerId: 'tp1', amountCents: 9000 });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { offerPackageTemplateId: 'tp1', offerUserId: 'u1', clubId: 'c1' } }),
      { stripeAccount: 'acct_1' },
    );
  });

  it('relaie cgvRevisionId dans la metadata offerCgvRevisionId quand fourni', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({ id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' }));
    (stripe.paymentIntents.create as jest.Mock).mockResolvedValue({ client_secret: 'pi_offer_secret' });

    await svc.createOfferPaymentIntent({ clubId: 'c1', userId: 'u1', kind: 'plan', offerId: 'pl1', amountCents: 3900, cgvRevisionId: 'rev-1' });

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ offerCgvRevisionId: 'rev-1' }) }),
      { stripeAccount: 'acct_1' },
    );
  });

  it('refuse si Stripe non ACTIVE', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'PENDING',
    });
    await expect(svc.createOfferPaymentIntent({ clubId: 'c1', userId: 'u1', kind: 'package', offerId: 'tp1', amountCents: 900 }))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });

  it('lève LEGAL_INFO_INCOMPLETE si Stripe est ACTIVE mais le socle légal du club est incomplet', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE',
    });
    await expect(svc.createOfferPaymentIntent({
      clubId: 'c1', userId: 'u1', kind: 'plan', offerId: 'pl1', amountCents: 3900,
    })).rejects.toThrow('LEGAL_INFO_INCOMPLETE');
  });
});

describe('createRecurringSubscription', () => {
  /** Club prêt à vendre en ligne (Stripe ACTIVE + socle légal complet via mockClub). */
  const sellingClub = () => mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' });
  const withCard = { id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_1' };
  const ARGS = {
    clubId: 'club-1', userId: 'u1', planId: 'p1', planName: 'Abo Padel',
    priceCents: 3000, periodMonths: 1, cancelAt: null, billingCycleAnchor: null,
  };

  it('crée la Subscription sur le compte connecté, sans application_fee', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(withCard);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    (stripe.products.create as jest.Mock).mockResolvedValue({ id: 'palova_plan_p1' });
    (stripe.subscriptions.create as jest.Mock).mockResolvedValue({ id: 'sub_1' });

    const res = await new StripeService().createRecurringSubscription(ARGS);

    const [payload, opts] = (stripe.subscriptions.create as jest.Mock).mock.calls[0];
    expect(opts).toEqual({ stripeAccount: 'acct_1' });
    // ⚠️ Invariant juridique : sans commission, le club est le vendeur et Palova n'est pas
    // prestataire de services de paiement. Ne JAMAIS ajouter de commission ici.
    expect(payload.application_fee_percent).toBeUndefined();
    expect(payload.customer).toBe('cus_1');
    expect(payload.default_payment_method).toBe('pm_1');
    expect(payload.items[0].price_data).toMatchObject({
      currency: 'eur', unit_amount: 3000, recurring: { interval: 'month', interval_count: 1 },
    });
    expect(payload.metadata).toMatchObject({ clubId: 'club-1', userId: 'u1', planId: 'p1' });
    // Rien à borner ni à caler : les deux champs restent absents du payload.
    expect(payload.cancel_at).toBeUndefined();
    expect(payload.billing_cycle_anchor).toBeUndefined();
    expect(res).toEqual({ stripeSubscriptionId: 'sub_1', currentPeriodEnd: null });
  });

  it('rattache le prix à un produit déterministe, créé une seule fois par plan', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(withCard);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    // 2e abonné au même plan : le produit existe déjà, Stripe refuse — sans conséquence.
    (stripe.products.create as jest.Mock).mockRejectedValue(
      Object.assign(new Error('already exists'), { code: 'resource_already_exists' }),
    );
    (stripe.subscriptions.create as jest.Mock).mockResolvedValue({ id: 'sub_1' });

    await new StripeService().createRecurringSubscription(ARGS);

    expect(stripe.products.create).toHaveBeenCalledWith(
      { id: 'palova_plan_p1', name: 'Abo Padel' },
      { stripeAccount: 'acct_1' },
    );
    const [payload] = (stripe.subscriptions.create as jest.Mock).mock.calls[0];
    expect(payload.items[0].price_data.product).toBe('palova_plan_p1');
  });

  it('remonte une vraie erreur produit (pas un conflit d’existence)', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(withCard);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    (stripe.products.create as jest.Mock).mockRejectedValue(
      Object.assign(new Error('api down'), { code: 'api_error' }),
    );

    await expect(new StripeService().createRecurringSubscription(ARGS)).rejects.toThrow('api down');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('passe cancel_at et billing_cycle_anchor quand ils sont fournis', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(withCard);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    (stripe.products.create as jest.Mock).mockResolvedValue({ id: 'palova_plan_p1' });
    (stripe.subscriptions.create as jest.Mock).mockResolvedValue({ id: 'sub_2' });

    await new StripeService().createRecurringSubscription({
      ...ARGS, planName: 'Saison',
      cancelAt: new Date('2027-07-01T00:00:00Z'),
      billingCycleAnchor: new Date('2027-03-01T00:00:00Z'),
    });

    const [payload] = (stripe.subscriptions.create as jest.Mock).mock.calls[0];
    expect(payload.cancel_at).toBe(Math.floor(Date.UTC(2027, 6, 1) / 1000));
    expect(payload.billing_cycle_anchor).toBe(Math.floor(Date.UTC(2027, 2, 1) / 1000));
    expect(payload.proration_behavior).toBe('create_prorations');
  });

  it('lit la fin de période sur l’item d’abonnement (API 2026-05-27)', async () => {
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue(withCard);
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    (stripe.products.create as jest.Mock).mockResolvedValue({ id: 'palova_plan_p1' });
    (stripe.subscriptions.create as jest.Mock).mockResolvedValue({
      id: 'sub_3',
      items: { data: [{ current_period_end: Math.floor(Date.UTC(2026, 3, 1) / 1000) }] },
    });

    const res = await new StripeService().createRecurringSubscription(ARGS);
    expect(res.currentPeriodEnd).toEqual(new Date('2026-04-01T00:00:00Z'));
  });

  it('refuse si le club ne peut pas vendre en ligne', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({
      stripeAccountId: null, stripeAccountStatus: 'PENDING',
    });
    await expect(new StripeService().createRecurringSubscription(ARGS))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('refuse sans carte enregistrée', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(sellingClub());
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    await expect(new StripeService().createRecurringSubscription(ARGS))
      .rejects.toThrow('PAYMENT_METHOD_REQUIRED');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });
});

describe('setSubscriptionCancelAt', () => {
  it('propage la date d’arrêt sur le compte connecté', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (stripe.subscriptions.update as jest.Mock).mockResolvedValue({ id: 'sub_1' });

    await new StripeService().setSubscriptionCancelAt('club-1', 'sub_1', new Date('2027-07-01T00:00:00Z'));

    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_1',
      { cancel_at: Math.floor(Date.UTC(2027, 6, 1) / 1000) },
      { stripeAccount: 'acct_1' },
    );
  });

  it('retire l’arrêt programmé avec cancel_at null', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (stripe.subscriptions.update as jest.Mock).mockResolvedValue({ id: 'sub_1' });

    await new StripeService().setSubscriptionCancelAt('club-1', 'sub_1', null);

    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_1', { cancel_at: null }, { stripeAccount: 'acct_1' },
    );
  });

  it('lève STRIPE_NOT_CONFIGURED si le club n’a pas de compte', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: null });
    await expect(new StripeService().setSubscriptionCancelAt('club-1', 'sub_1', null))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });
});

describe('attachCardFromSetupIntent', () => {
  const clubStripe = () => mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' });

  const setup = (opts: { previous?: string | null } = {}) => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(clubStripe());
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: opts.previous ?? null,
    });
    (stripe.setupIntents.retrieve as jest.Mock).mockResolvedValue({
      id: 'seti_1', status: 'succeeded', payment_method: 'pm_new', customer: 'cus_1',
    });
    (stripe.paymentMethods.retrieve as jest.Mock).mockResolvedValue({
      card: { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2030 },
    });
    (prisma.clubStripeCustomer.update as jest.Mock).mockResolvedValue({});
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([]);
  };

  it('stocke l’identifiant ET les details de la nouvelle carte', async () => {
    setup();
    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');
    expect(prisma.clubStripeCustomer.update).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        defaultPaymentMethodId: 'pm_new',
        cardBrand: 'visa', cardLast4: '4242', cardExpMonth: 4, cardExpYear: 2030,
      },
    }));
  });

  // ⚠️ Sans ce nettoyage, getMyPaymentMethod servirait les 4 chiffres de l'ANCIENNE carte :
  // son backfill paresseux ne se déclenche que quand cardLast4 est null.
  it('efface les details plutot que de garder ceux de l’ancienne carte si Stripe est muet', async () => {
    setup({ previous: 'pm_old' });
    (stripe.paymentMethods.retrieve as jest.Mock).mockRejectedValue(new Error('stripe down'));
    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');
    expect(prisma.clubStripeCustomer.update).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        defaultPaymentMethodId: 'pm_new',
        cardBrand: null, cardLast4: null, cardExpMonth: null, cardExpYear: null,
      },
    }));
  });

  it('refuse un SetupIntent qui n’a pas abouti', async () => {
    setup();
    (stripe.setupIntents.retrieve as jest.Mock).mockResolvedValue({
      id: 'seti_1', status: 'requires_action', payment_method: 'pm_new', customer: 'cus_1',
    });
    await expect(svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1')).rejects.toThrow('CARD_SETUP_INCOMPLETE');
    expect(prisma.clubStripeCustomer.update).not.toHaveBeenCalled();
  });

  // ⚠️ Le contrôle qui empêche un membre de faire enregistrer la carte d'un AUTRE sur son
  // compte : le SetupIntent doit appartenir au Customer Stripe de l'appelant.
  it('refuse un SetupIntent qui appartient a un autre client Stripe', async () => {
    setup();
    (stripe.setupIntents.retrieve as jest.Mock).mockResolvedValue({
      id: 'seti_1', status: 'succeeded', payment_method: 'pm_new', customer: 'cus_autre',
    });
    await expect(svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1')).rejects.toThrow('CARD_SETUP_INCOMPLETE');
    expect(prisma.clubStripeCustomer.update).not.toHaveBeenCalled();
  });

  it('repointe TOUS les abonnements reconduits sur la nouvelle carte', async () => {
    setup({ previous: 'pm_old' });
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([
      { stripeSubscriptionId: 'sub_1' }, { stripeSubscriptionId: 'sub_2' },
    ]);
    (stripe.subscriptions.update as jest.Mock).mockResolvedValue({});

    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');

    // Seuls les abonnements RECURRING encore couvrants et déjà créés chez Stripe.
    expect(prisma.subscription.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        clubId: 'club-1', userId: 'u1',
        billingMode: 'RECURRING',
        status: { in: ['ACTIVE', 'PAST_DUE'] },
        stripeSubscriptionId: { not: null },
      },
    }));
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_1', { default_payment_method: 'pm_new' }, { stripeAccount: 'acct_1' });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_2', { default_payment_method: 'pm_new' }, { stripeAccount: 'acct_1' });
  });

  it('n’appelle pas Stripe quand le joueur n’a aucun abonnement reconduit', async () => {
    setup();
    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  // Un abonnement annulé chez Stripe entre-temps ne doit ni faire échouer l'enregistrement
  // de la carte, ni empêcher les abonnements SUIVANTS d'être resynchronisés.
  it('un abonnement introuvable chez Stripe n’arrete ni la carte ni les suivants', async () => {
    setup();
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([
      { stripeSubscriptionId: 'sub_mort' }, { stripeSubscriptionId: 'sub_vivant' },
    ]);
    (stripe.subscriptions.update as jest.Mock)
      .mockRejectedValueOnce(new Error('No such subscription'))
      .mockResolvedValueOnce({});

    await expect(svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1')).resolves.toBeUndefined();
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_vivant', { default_payment_method: 'pm_new' }, { stripeAccount: 'acct_1' });
    expect(prisma.clubStripeCustomer.update).toHaveBeenCalled();
  });

  it('detache l’ancienne carte, APRES avoir repointe les abonnements', async () => {
    setup({ previous: 'pm_old' });
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([{ stripeSubscriptionId: 'sub_1' }]);
    (stripe.subscriptions.update as jest.Mock).mockResolvedValue({});
    (stripe.paymentMethods.detach as jest.Mock).mockResolvedValue({});

    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');

    expect(stripe.paymentMethods.detach).toHaveBeenCalledWith('pm_old', undefined, { stripeAccount: 'acct_1' });
    // ⚠️ L'ORDRE fait foi : détacher avant de repointer laisserait l'abonnement pointer un
    // instant sur une carte détachée — une échéance tombant dans cette fenêtre échouerait.
    const ordreDetach = (stripe.paymentMethods.detach as jest.Mock).mock.invocationCallOrder[0];
    const ordreUpdate = (stripe.subscriptions.update as jest.Mock).mock.invocationCallOrder[0];
    expect(ordreUpdate).toBeLessThan(ordreDetach);
  });

  it('ne detache rien quand il n’y avait aucune carte', async () => {
    setup({ previous: null });
    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');
    expect(stripe.paymentMethods.detach).not.toHaveBeenCalled();
  });

  // Re-poser la MÊME carte (le joueur ressaisit les mêmes chiffres) ne doit pas la détacher :
  // elle serait détachée juste après avoir été enregistrée.
  it('ne detache pas la carte qu’on vient d’enregistrer', async () => {
    setup({ previous: 'pm_new' });
    await svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1');
    expect(stripe.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it('un detachement en echec ne fait pas echouer l’enregistrement', async () => {
    setup({ previous: 'pm_old' });
    (stripe.paymentMethods.detach as jest.Mock).mockRejectedValue(new Error('already detached'));
    await expect(svc.attachCardFromSetupIntent('club-1', 'u1', 'seti_1')).resolves.toBeUndefined();
    expect(prisma.clubStripeCustomer.update).toHaveBeenCalled();
  });
});

describe('createPaymentMethodSetupIntent', () => {
  const armer = () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(
      mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE' }));
    (prisma.clubStripeCustomer.findUnique as jest.Mock).mockResolvedValue({
      id: 'csc-1', stripeCustomerId: 'cus_1', defaultPaymentMethodId: null,
    });
    (stripe.setupIntents.create as jest.Mock).mockResolvedValue({ id: 'seti_1', client_secret: 'seti_secret' });
    (stripe.customerSessions.create as jest.Mock).mockResolvedValue({ client_secret: 'cuss_secret' });
  };

  it('cree un SetupIntent off_session sur le compte connecte', async () => {
    armer();
    const r = await svc.createPaymentMethodSetupIntent({ clubId: 'club-1', userId: 'u1' });
    expect(r.clientSecret).toBe('seti_secret');
    expect(stripe.setupIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1', usage: 'off_session', payment_method_types: ['card'],
      }),
      { stripeAccount: 'acct_1' },
    );
  });

  // ⚠️ Invariant : les métadonnées ne portent NI `offerUserId`, NI `reservationId`, NI
  // `tournamentRegistrationId`/`eventRegistrationId`. Chacune déclencherait une branche du
  // filet `setup_intent.succeeded`, qui poserait la carte sans repointer les abonnements ni
  // détacher l'ancienne — c'est la route `confirm` qui doit attacher, elle seule sait le faire.
  it('ne porte aucune metadonnee qui declencherait le filet du webhook', async () => {
    armer();
    await svc.createPaymentMethodSetupIntent({ clubId: 'club-1', userId: 'u1' });
    const meta = (stripe.setupIntents.create as jest.Mock).mock.calls[0][0].metadata;
    expect(meta.offerUserId).toBeUndefined();
    expect(meta.reservationId).toBeUndefined();
    expect(meta.tournamentRegistrationId).toBeUndefined();
    expect(meta.eventRegistrationId).toBeUndefined();
    expect(meta.clubId).toBe('club-1');
  });

  it('refuse si le club ne peut pas vendre en ligne', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(mockClub({ stripeAccountId: null }));
    await expect(svc.createPaymentMethodSetupIntent({ clubId: 'club-1', userId: 'u1' }))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
  });

  it('refuse si le socle legal du club est incomplet', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(
      mockClub({ stripeAccountId: 'acct_1', stripeAccountStatus: 'ACTIVE', siret: null }));
    await expect(svc.createPaymentMethodSetupIntent({ clubId: 'club-1', userId: 'u1' }))
      .rejects.toThrow('LEGAL_INFO_INCOMPLETE');
  });
});

describe('detachCard', () => {
  it('détache le PaymentMethod sur le compte connecté', async () => {
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ stripeAccountId: 'acct_1' });
    (stripe.paymentMethods.detach as jest.Mock).mockResolvedValue({ id: 'pm_123' });
    await new StripeService().detachCard('club-1', 'pm_123');
    expect(stripe.paymentMethods.detach).toHaveBeenCalledWith('pm_123', undefined, { stripeAccount: 'acct_1' });
  });
});
