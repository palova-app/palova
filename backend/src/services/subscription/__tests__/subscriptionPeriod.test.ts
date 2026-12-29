import {
  computeWindow, addMonths, proratedPriceCents, MIN_SELLABLE_CENTS, planSellability,
  renewalDeadline, cancelFloor, RENEWAL_NOTICE_LEAD_DAYS, nextAnchorAfter,
  coverageEndsAt, isCovering, coveringWhere,
  monthlyCentsOf, countsInRecurringRevenue, COVERING_STATUSES, priceNow,
} from '../subscriptionPeriod';

const PLAN = { periodMonths: 12, fixedStartAt: null, fixedEndAt: null };

describe('addMonths', () => {
  it('31 janvier + 1 mois → 28 février (pas le 3 mars)', () => {
    expect(addMonths(new Date('2026-01-31T10:00:00Z'), 1)).toEqual(new Date('2026-02-28T10:00:00Z'));
  });

  it('29 février d’une année bissextile + 12 mois → 28 février (année non bissextile)', () => {
    expect(addMonths(new Date('2024-02-29T10:00:00Z'), 12)).toEqual(new Date('2025-02-28T10:00:00Z'));
  });

  it('cas normal sans débordement', () => {
    // Même saison DST (Europe/Paris) des deux côtés, pour isoler le clampage de jour
    // d'un éventuel décalage d'heure locale (hors sujet de ce test).
    expect(addMonths(new Date('2026-01-15T10:00:00Z'), 1)).toEqual(new Date('2026-02-15T10:00:00Z'));
  });
});

describe('computeWindow', () => {
  it('fenêtre glissante : part de l’achat, dure periodMonths', () => {
    const purchasedAt = new Date('2026-03-15T10:00:00Z');
    const w = computeWindow(PLAN, purchasedAt);
    expect(w.startedAt).toEqual(purchasedAt);
    expect(w.expiresAt).toEqual(new Date('2027-03-15T10:00:00Z'));
  });

  it('fenêtre fixe : achat avant l’ouverture → démarre à l’ouverture', () => {
    const plan = { periodMonths: 1, fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-07-01T00:00:00Z') };
    const w = computeWindow(plan, new Date('2026-08-10T00:00:00Z'));
    expect(w.startedAt).toEqual(new Date('2026-09-01T00:00:00Z'));
    expect(w.expiresAt).toEqual(new Date('2027-07-01T00:00:00Z'));
  });

  it('fenêtre fixe : achat en cours de saison → démarre à l’achat, finit à la date fixe', () => {
    const plan = { periodMonths: 1, fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-07-01T00:00:00Z') };
    const w = computeWindow(plan, new Date('2027-02-01T00:00:00Z'));
    expect(w.startedAt).toEqual(new Date('2027-02-01T00:00:00Z'));
    expect(w.expiresAt).toEqual(new Date('2027-07-01T00:00:00Z'));
  });

  it('fenêtre fixe : achat exactement à l’ouverture → démarre à l’ouverture', () => {
    const plan = { periodMonths: 1, fixedStartAt: new Date('2026-09-01T00:00:00Z'), fixedEndAt: new Date('2027-07-01T00:00:00Z') };
    const w = computeWindow(plan, new Date('2026-09-01T00:00:00Z'));
    expect(w.startedAt).toEqual(new Date('2026-09-01T00:00:00Z'));
    expect(w.expiresAt).toEqual(new Date('2027-07-01T00:00:00Z'));
  });
});

describe('proratedPriceCents', () => {
  const SEASON = { periodMonths: 1, fixedStartAt: new Date('2026-01-01T00:00:00Z'), fixedEndAt: new Date('2026-12-31T00:00:00Z') };

  it('prorate:false → plein tarif même en pleine saison', () => {
    const mid = new Date('2026-07-01T00:00:00Z');
    expect(proratedPriceCents({ ...SEASON, prorate: false }, 19000, mid)).toBe(19000);
    // …et le défaut (absent) reste au prorata : aucun plan existant ne change de prix.
    expect(proratedPriceCents(SEASON, 19000, mid)).toBeLessThan(19000);
  });

  it('priceNow suit le réglage du plan (prorateSeason), en euros', () => {
    const row = { isActive: true, billingMode: 'ONE_OFF' as const, periodMonths: 12, periodPrice: '190.00',
      fixedStartAt: SEASON.fixedStartAt, fixedEndAt: SEASON.fixedEndAt, saleOpensAt: null, saleClosesAt: null };
    const mid = new Date('2026-07-01T00:00:00Z');
    expect(priceNow({ ...row, prorateSeason: false }, mid)).toBe('190.00');
    expect(Number(priceNow({ ...row, prorateSeason: true }, mid))).toBeLessThan(190);
  });

  it('plein tarif sans fenêtre fixe', () => {
    const plan = { periodMonths: 12, fixedStartAt: null, fixedEndAt: null };
    expect(proratedPriceCents(plan, 30000, new Date('2026-06-01T00:00:00Z'))).toBe(30000);
  });

  it('plein tarif si l’achat précède l’ouverture', () => {
    expect(proratedPriceCents(SEASON, 30000, new Date('2025-12-01T00:00:00Z'))).toBe(30000);
  });

  it('moitié de saison → moitié du prix (arrondi au centime)', () => {
    // 2026-07-02 : 182 jours restants sur 364 → exactement la moitié
    expect(proratedPriceCents(SEASON, 30000, new Date('2026-07-02T00:00:00Z'))).toBe(15000);
  });

  it('saison terminée → 0', () => {
    expect(proratedPriceCents(SEASON, 30000, new Date('2027-01-05T00:00:00Z'))).toBe(0);
  });

  it('ratio non entier, fraction > 0,5 → l’arrondi (pas un floor déguisé) fait foi', () => {
    // 2026-04-10 : 265 jours restants sur 364 → 30000*265/364 = 21840,659... → 21841
    // (Math.floor donnerait 21840, à tort)
    expect(proratedPriceCents(SEASON, 30000, new Date('2026-04-10T00:00:00Z'))).toBe(21841);
  });

  it('ratio non entier, fraction < 0,5 → l’arrondi (pas un ceil déguisé) fait foi', () => {
    // 2026-12-23 : 8 jours restants sur 364 → 30000*8/364 = 659,3406... → 659
    // (Math.ceil donnerait 660, à tort)
    expect(proratedPriceCents(SEASON, 30000, new Date('2026-12-23T00:00:00Z'))).toBe(659);
  });

  it('le plancher de vendabilité est à 1 €', () => {
    expect(MIN_SELLABLE_CENTS).toBe(100);
  });
});

describe('planSellability', () => {
  const base = {
    isActive: true, billingMode: 'ONE_OFF' as const, periodMonths: 12,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
    priceCents: 30000,
  };
  const ctx = { canSellOnline: true, channel: 'ONLINE' as const };
  const NOW = new Date('2026-06-01T00:00:00Z');

  it('vendable par défaut', () => {
    expect(planSellability(base, NOW, ctx)).toEqual({ sellable: true, reason: null });
  });

  it('désactivée à la main', () => {
    expect(planSellability({ ...base, isActive: false }, NOW, ctx)).toEqual({ sellable: false, reason: 'INACTIVE' });
  });

  it('avant l’ouverture de commercialisation', () => {
    expect(planSellability({ ...base, saleOpensAt: new Date('2026-07-01T00:00:00Z') }, NOW, ctx)).toEqual({ sellable: false, reason: 'SALE_NOT_OPEN' });
  });

  it('après la fermeture de commercialisation', () => {
    expect(planSellability({ ...base, saleClosesAt: new Date('2026-05-01T00:00:00Z') }, NOW, ctx)).toEqual({ sellable: false, reason: 'SALE_CLOSED' });
  });

  it('saison terminée', () => {
    const season = { ...base, fixedStartAt: new Date('2025-01-01T00:00:00Z'), fixedEndAt: new Date('2026-01-01T00:00:00Z') };
    expect(planSellability(season, NOW, ctx)).toEqual({ sellable: false, reason: 'SEASON_OVER' });
  });

  it('reste de saison sous le plancher → raison distincte de la saison terminée', () => {
    const season = { ...base, fixedStartAt: new Date('2026-01-01T00:00:00Z'), fixedEndAt: new Date('2026-06-01T00:01:00Z'), priceCents: 30000 };
    expect(planSellability(season, NOW, ctx)).toEqual({ sellable: false, reason: 'BELOW_MIN_PRICE' });
  });

  it('reste à exactement le plancher (100 c) → vendable', () => {
    // 2026-01-01 → 2027-01-01 (365 j), 36500 c, il reste exactement 1 jour → 100 c pile
    const season = { ...base, fixedStartAt: new Date('2026-01-01T00:00:00Z'), fixedEndAt: new Date('2027-01-01T00:00:00Z'), priceCents: 36500 };
    expect(planSellability(season, new Date('2026-12-31T00:00:00Z'), ctx)).toEqual({ sellable: true, reason: null });
  });

  it('reste à 1 centime sous le plancher (99 c) → non vendable', () => {
    // même fenêtre, prix ajusté pour que le dernier jour vaille 99 c pile
    const season = { ...base, fixedStartAt: new Date('2026-01-01T00:00:00Z'), fixedEndAt: new Date('2027-01-01T00:00:00Z'), priceCents: 36135 };
    expect(planSellability(season, new Date('2026-12-31T00:00:00Z'), ctx)).toEqual({ sellable: false, reason: 'BELOW_MIN_PRICE' });
  });

  it('le reconduit exige la vente en ligne', () => {
    const rec = { ...base, billingMode: 'RECURRING' as const };
    expect(planSellability(rec, NOW, { ...ctx, canSellOnline: false })).toEqual({ sellable: false, reason: 'ONLINE_REQUIRED' });
  });

  it('le reconduit n’est jamais vendable en caisse', () => {
    const rec = { ...base, billingMode: 'RECURRING' as const };
    expect(planSellability(rec, NOW, { canSellOnline: true, channel: 'COUNTER' })).toEqual({ sellable: false, reason: 'ONLINE_ONLY' });
  });
});

describe('nextAnchorAfter', () => {
  // Toutes les dates de ce bloc vivent dans le même régime horaire (CEST 2026) : une fenêtre
  // à cheval sur un changement d'heure décalerait l'instant UTC attendu d'une heure.
  it('prochain anniversaire mensuel de l’ouverture', () => {
    expect(nextAnchorAfter(new Date('2026-09-01T00:00:00Z'), new Date('2026-09-15T00:00:00Z')))
      .toEqual(new Date('2026-10-01T00:00:00Z'));
  });

  it('saute autant de mois que nécessaire', () => {
    expect(nextAnchorAfter(new Date('2026-05-01T00:00:00Z'), new Date('2026-08-10T00:00:00Z')))
      .toEqual(new Date('2026-09-01T00:00:00Z'));
  });

  it('strictement APRÈS : à l’instant pile de l’ouverture, on vise le mois suivant', () => {
    expect(nextAnchorAfter(new Date('2026-09-01T00:00:00Z'), new Date('2026-09-01T00:00:00Z')))
      .toEqual(new Date('2026-10-01T00:00:00Z'));
  });

  it('ouverture encore à venir : elle est déjà le bon ancrage', () => {
    expect(nextAnchorAfter(new Date('2026-10-01T00:00:00Z'), new Date('2026-09-15T00:00:00Z')))
      .toEqual(new Date('2026-10-01T00:00:00Z'));
  });

  it('le jour du mois est conservé, jamais rogné par un mois court traversé', () => {
    // 31 mai : juin est clampé au 30 (dépassé), mais juillet retrouve bien le 31 — un cumul
    // de +1 mois sur la date CLAMPÉE aurait rendu le 30 juillet.
    expect(nextAnchorAfter(new Date('2026-05-31T00:00:00Z'), new Date('2026-06-30T12:00:00Z')))
      .toEqual(new Date('2026-07-31T00:00:00Z'));
  });
});

describe('renewalDeadline', () => {
  const NOW = new Date('2026-06-01T00:00:00Z');
  const EXP = new Date('2026-07-01T00:00:00Z');

  it('null en paiement unique : rien ne se reconduit', () => {
    expect(renewalDeadline({ billingMode: 'ONE_OFF', periodMonths: 12, commitmentEndsAt: null, expiresAt: EXP }, NOW)).toBeNull();
  });

  it('null pour un mensuel sans engagement : résiliable à tout moment, donc exempt', () => {
    expect(renewalDeadline({ billingMode: 'RECURRING', periodMonths: 1, commitmentEndsAt: null, expiresAt: EXP }, NOW)).toBeNull();
  });

  it('la fin d’engagement tant qu’elle court', () => {
    const commit = new Date('2027-01-01T00:00:00Z');
    expect(renewalDeadline({ billingMode: 'RECURRING', periodMonths: 1, commitmentEndsAt: commit, expiresAt: EXP }, NOW)).toEqual(commit);
  });

  it('la fin de période une fois l’engagement échu', () => {
    const commit = new Date('2026-01-01T00:00:00Z');
    expect(renewalDeadline({ billingMode: 'RECURRING', periodMonths: 1, commitmentEndsAt: commit, expiresAt: EXP }, NOW)).toEqual(EXP);
  });

  it('la fin de période pour un annuel sans engagement', () => {
    expect(renewalDeadline({ billingMode: 'RECURRING', periodMonths: 12, commitmentEndsAt: null, expiresAt: EXP }, NOW)).toEqual(EXP);
  });

  it('l’avis part 60 jours avant, au milieu de la fenêtre légale 3 mois → 1 mois', () => {
    expect(RENEWAL_NOTICE_LEAD_DAYS).toBe(60);
  });
});

describe('cancelFloor', () => {
  const NOW = new Date('2026-06-01T00:00:00Z');

  it('borne à la fin d’engagement', () => {
    const commit = new Date('2027-01-01T00:00:00Z');
    expect(cancelFloor({ commitmentEndsAt: commit, freeExitSince: null }, NOW)).toEqual(commit);
  });

  it('sans engagement, on peut arrêter tout de suite', () => {
    expect(cancelFloor({ commitmentEndsAt: null, freeExitSince: null }, NOW)).toEqual(NOW);
  });

  it('engagement échu : plus de borne', () => {
    expect(cancelFloor({ commitmentEndsAt: new Date('2026-01-01T00:00:00Z'), freeExitSince: null }, NOW)).toEqual(NOW);
  });

  it('la sortie libre efface la borne d’engagement', () => {
    const commit = new Date('2027-01-01T00:00:00Z');
    expect(cancelFloor({ commitmentEndsAt: commit, freeExitSince: new Date('2026-05-01T00:00:00Z') }, NOW)).toEqual(NOW);
  });
});

describe('coverageEndsAt / isCovering', () => {
  const NOW = new Date('2026-06-01T00:00:00Z');
  const FAR = new Date('2027-01-01T00:00:00Z');

  it('sans arrêt programmé, la fin de période fait foi', () => {
    expect(coverageEndsAt({ expiresAt: FAR, cancelAt: null })).toEqual(FAR);
  });

  it('un arrêt programmé AVANT la fin de période avance l’extinction', () => {
    const stop = new Date('2026-08-01T00:00:00Z');
    expect(coverageEndsAt({ expiresAt: FAR, cancelAt: stop })).toEqual(stop);
  });

  it('un arrêt programmé APRÈS la fin de période ne prolonge rien', () => {
    expect(coverageEndsAt({ expiresAt: FAR, cancelAt: new Date('2028-01-01T00:00:00Z') })).toEqual(FAR);
  });

  // Le cas qui motive tout : sur une offre à paiement unique, le club programme l'arrêt et
  // le membre continuait de réserver gratuitement jusqu'au bout de la période payée.
  it('un arrêt programmé PASSÉ n’ouvre plus de droits, même avec expiresAt lointain', () => {
    expect(isCovering({ status: 'ACTIVE', expiresAt: FAR, cancelAt: new Date('2026-05-01T00:00:00Z') }, NOW)).toBe(false);
  });

  it('un arrêt programmé FUTUR laisse couvrir jusque-là', () => {
    expect(isCovering({ status: 'ACTIVE', expiresAt: FAR, cancelAt: new Date('2026-07-01T00:00:00Z') }, NOW)).toBe(true);
  });

  it('l’instant exact de l’arrêt ne couvre plus (borne exclusive, comme expiresAt)', () => {
    expect(isCovering({ status: 'ACTIVE', expiresAt: FAR, cancelAt: NOW }, NOW)).toBe(false);
  });

  it('PAST_DUE couvre encore, CANCELLED jamais', () => {
    expect(isCovering({ status: 'PAST_DUE', expiresAt: FAR, cancelAt: null }, NOW)).toBe(true);
    expect(isCovering({ status: 'CANCELLED', expiresAt: FAR, cancelAt: null }, NOW)).toBe(false);
  });

  it('une période expirée ne couvre pas, même sans arrêt programmé', () => {
    expect(isCovering({ status: 'ACTIVE', expiresAt: new Date('2026-05-01T00:00:00Z'), cancelAt: null }, NOW)).toBe(false);
  });
});

describe('coveringWhere', () => {
  const NOW = new Date('2026-06-01T00:00:00Z');

  it('garde statut et échéance au premier niveau, l’arrêt programmé seul dans le OR', () => {
    expect(coveringWhere(NOW)).toEqual({
      status: { in: ['ACTIVE', 'PAST_DUE'] },
      expiresAt: { gt: NOW },
      OR: [{ cancelAt: null }, { cancelAt: { gt: NOW } }],
    });
  });

  it('un arrêt programmé nul reste couvrant (sinon toutes les lignes disparaîtraient)', () => {
    expect(coveringWhere(NOW).OR).toContainEqual({ cancelAt: null });
  });
});

describe('monthlyCentsOf', () => {
  // ⚠️ Le prix figé porte une PÉRIODE, pas un mois. Sans la division, une offre annuelle
  // gonflerait le revenu récurrent d'un facteur douze.
  it('ramène le prix de la période au mois', () => {
    expect(monthlyCentsOf({ periodPriceSnapshot: '600.00', periodMonths: 12 })).toBe(5000);
    expect(monthlyCentsOf({ periodPriceSnapshot: '49.00', periodMonths: 1 })).toBe(4900);
    expect(monthlyCentsOf({ periodPriceSnapshot: '150.00', periodMonths: 3 })).toBe(5000);
  });

  it('une période illisible ou nulle vaut un mois, jamais une division par zéro', () => {
    expect(monthlyCentsOf({ periodPriceSnapshot: '49.00', periodMonths: 0 })).toBe(4900);
  });

  it('arrondit au centime', () => {
    expect(monthlyCentsOf({ periodPriceSnapshot: '100.00', periodMonths: 3 })).toBe(3333);
  });
});

describe('countsInRecurringRevenue', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const sub = (status: string, expiresAt: string) => ({ status, expiresAt: new Date(expiresAt) });

  it('un abonnement actif et non expiré compte', () => {
    expect(countsInRecurringRevenue(sub('ACTIVE', '2026-07-01T00:00:00Z'), now)).toBe(true);
  });

  it('un abonnement expiré ne compte plus, même ACTIVE', () => {
    expect(countsInRecurringRevenue(sub('ACTIVE', '2026-06-01T00:00:00Z'), now)).toBe(false);
  });

  // ⚠️ Une facture impayée n'est pas une recette — mais ce n'est pas un verrou d'accès pour
  // autant (cf. COVERING_STATUSES). La page le compte à part, nommé.
  it('PAST_DUE est écarté du revenu, et c’est délibéré', () => {
    expect(countsInRecurringRevenue(sub('PAST_DUE', '2026-07-01T00:00:00Z'), now)).toBe(false);
    expect(COVERING_STATUSES).toContain('PAST_DUE');
  });

  it('un abonnement annulé ne compte pas', () => {
    expect(countsInRecurringRevenue(sub('CANCELLED', '2026-07-01T00:00:00Z'), now)).toBe(false);
  });
});
