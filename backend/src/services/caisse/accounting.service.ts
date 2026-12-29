import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { saleNature, SALE_NATURES, type SaleNature, type SaleReservationType } from './saleNature';
import { monthlyCentsOf, countsInRecurringRevenue } from '../subscription/subscriptionPeriod';
import { rateInForce, splitVat, isValidVatRate, type VatRateRow } from './vatRates';
import { csvFr } from '../../utils/csvFr';

/**
 * ⚠️ `MONEY_METHODS` décide de ce qui compte comme ARGENT ENCAISSÉ, par opposition au prépayé
 * (carnet, porte-monnaie, abonnement), qui occupe un terrain sans faire entrer un euro ce
 * mois-ci. Elle DOIT rester déclarée ici, sous cette forme littérale :
 * `frontend/__tests__/lib/caisse/paymentMethods.test.ts` lit ce fichier et y cherche ce tableau. Elle est
 * recopiée dans memberStats/package/paymentOwnership — ne pas en ajouter une de plus, importer.
 */
export const MONEY_METHODS = ['CASH', 'CARD', 'TRANSFER', 'ONLINE', 'OTHER', 'VOUCHER', 'CHEQUE', 'CLUB'];
export const isMoney = (m: string) => MONEY_METHODS.includes(m);

/**
 * Les statuts qui représentent un euro réellement entré.
 *
 * ⚠️ `REFUNDED` EN FAIT PARTIE : son montant a bien été encaissé, c'est la ligne `Refund` qui
 * le retire. L'exclure ici le retrancherait deux fois.
 * ⚠️ Aucun chemin ne crée aujourd'hui de paiement `PENDING`/`AUTHORIZED`/`FAILED` (le défaut
 * est `CAPTURED`) — le filtre est posé AVANT que le paiement en ligne différé n'existe, et il
 * doit l'être dans les DEUX services qui totalisent de l'argent (ici et
 * `package.service.dailySummary`), sinon la compta du mois et la caisse du jour se
 * contrediraient sur la même journée.
 */
export const COLLECTED_STATUSES = ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

/** Les clés dont `saleNature` a besoin, telles qu'on les sélectionne en base. */
const NATURE_SELECT = {
  noShow: true,
  memberPackageId: true,
  subscriptionId: true,
  tournamentRegistrationId: true,
  eventRegistrationId: true,
  reservation: { select: { type: true } },
} as const;

const NOM_SELECT = { select: { firstName: true, lastName: true } } as const;

/** Les mêmes clés, plus de quoi nommer le payeur (export comptable). */
const EXPORT_SELECT = {
  ...NATURE_SELECT,
  payerName: true,
  participant: { select: { user: NOM_SELECT } },
  reservation: { select: { type: true, user: NOM_SELECT } },
  memberPackage: { select: { user: NOM_SELECT } },
  subscriptionSale: { select: { user: NOM_SELECT } },
  tournamentRegistration: { select: { captain: NOM_SELECT } },
  eventRegistration: { select: { user: NOM_SELECT } },
} as const;

type Nom = { firstName: string; lastName: string } | null;
interface PayeurRow {
  payerName: string | null;
  participant?: { user: Nom } | null;
  reservation?: { user?: Nom } | null;
  memberPackage?: { user: Nom } | null;
  subscriptionSale?: { user: Nom } | null;
  tournamentRegistration?: { captain: Nom } | null;
  eventRegistration?: { user: Nom } | null;
}

/**
 * Le payeur d'une ligne : le nom saisi au comptoir, sinon le joueur rattaché au paiement.
 * ⚠️ `payerName` est facultatif et presque toujours vide : la colonne « Payeur » de l'export
 * sortait blanche. Même ordre de repli que le journal de caisse (`DayJournal.label`) : le
 * participant qui a réglé SA part passe avant l'organisateur de la réservation.
 */
function payeurDe(r: PayeurRow | null | undefined): string {
  if (!r) return '';
  if (r.payerName) return r.payerName;
  const u = r.participant?.user ?? r.memberPackage?.user ?? r.subscriptionSale?.user
    ?? r.tournamentRegistration?.captain ?? r.eventRegistration?.user ?? r.reservation?.user;
  return u ? `${u.firstName} ${u.lastName}`.trim() : '';
}

interface NatureRow {
  noShow: boolean;
  memberPackageId: string | null;
  subscriptionId: string | null;
  tournamentRegistrationId: string | null;
  eventRegistrationId: string | null;
  reservation: { type: SaleReservationType } | null;
}

const natureOf = (r: NatureRow): SaleNature =>
  saleNature({
    noShow: r.noShow,
    memberPackageId: r.memberPackageId,
    subscriptionId: r.subscriptionId,
    tournamentRegistrationId: r.tournamentRegistrationId,
    eventRegistrationId: r.eventRegistrationId,
    reservationType: r.reservation?.type ?? null,
  });

/** Accumulateur montant + nombre de lignes, sur une clé quelconque. */
class Tally<K> {
  private readonly rows = new Map<K, { amount: Prisma.Decimal; count: number }>();

  add(key: K, amount: Prisma.Decimal | number, countsAsLine: boolean) {
    const cur = this.rows.get(key) ?? { amount: new Prisma.Decimal(0), count: 0 };
    cur.amount = cur.amount.plus(amount);
    if (countsAsLine) cur.count += 1;
    this.rows.set(key, cur);
  }

  /** Rangé du plus gros au plus petit — la page les lit de haut en bas. */
  entries(): { key: K; amount: string; count: number }[] {
    return [...this.rows.entries()]
      .sort((a, b) => b[1].amount.comparedTo(a[1].amount))
      .map(([key, v]) => ({ key, amount: v.amount.toFixed(2), count: v.count }));
  }
}

/** Une fenêtre de temps, et ce qu'on en retient : l'encaissé, rien d'autre. */
interface Window { from: Date; to: Date }

export interface PeriodTotal { collected: string }

/**
 * Libellés de nature pour l'EXPORT seulement.
 *
 * ⚠️ Ce ne sont pas les libellés de l'écran (`frontend/lib/caisse/saleNature.ts`), et c'est voulu :
 * ce fichier part chez un comptable, où « Terrains » se lit mieux en « Location de terrain ».
 * Les deux registres portent les mêmes CLÉS — `saleNature.test.ts` garde la liste alignée des
 * deux côtés — mais chacun parle à son lecteur.
 */
const SALE_NATURE_LABELS: Record<SaleNature, string> = {
  COURT: 'Location de terrain',
  COACHING: 'Cours et coaching',
  TOURNAMENT: 'Inscriptions tournoi',
  EVENT: 'Inscriptions animation',
  PACKAGE_SALE: 'Vente de carnet',
  SUBSCRIPTION_SALE: 'Vente d’abonnement',
  NO_SHOW: 'Absence facturée',
  OTHER: 'Autre',
};

export interface NatureTotal { nature: SaleNature; amount: string; count: number }
export interface CollectorTotal { userId: string | null; name: string | null; amount: string; count: number }
export interface CustomMethodTotal { note: string | null; amount: string; count: number }

export class AccountingService {
  /** Récap mensuel net des remboursements, fuseau du club. */
  async monthlySummary(clubId: string, year: number, month: number) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw new Error('VALIDATION_ERROR');
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { timezone: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const start = DateTime.fromObject({ year, month, day: 1 }, { zone: club.timezone }).startOf('month');
    if (!start.isValid) throw new Error('VALIDATION_ERROR');
    const end = start.plus({ months: 1 });

    // Les deux repères : le mois d'avant, et le même mois l'an dernier. « 91,75 € » ne se lit
    // pas tout seul — c'est beaucoup ou peu selon le club, la saison et le mois.
    const prevWin: Window = { from: start.minus({ months: 1 }).toJSDate(), to: start.toJSDate() };
    const yearWin: Window = { from: start.minus({ years: 1 }).toJSDate(), to: end.minus({ years: 1 }).toJSDate() };
    const inWin = (w: Window, d: Date) => d >= w.from && d < w.to;

    const [payments, refunds, refPayments, refRefunds] = await Promise.all([
      prisma.payment.findMany({
        where: {
          clubId,
          createdAt: { gte: start.toJSDate(), lt: end.toJSDate() },
          status: { in: [...COLLECTED_STATUSES] },
        },
        select: { amount: true, method: true, createdAt: true, note: true, createdByUserId: true, ...NATURE_SELECT },
      }),
      prisma.refund.findMany({
        where: { clubId, createdAt: { gte: start.toJSDate(), lt: end.toJSDate() } },
        select: {
          amount: true, method: true, createdAt: true, createdByUserId: true,
          payment: { select: NATURE_SELECT },
        },
      }),
      // ⚠️ UNE seule requête pour les DEUX fenêtres (un `OR` d'intervalles), rangée ensuite en
      // mémoire : une requête par fenêtre tomberait dans le piège du mock Prisma unique, qui
      // rend la même valeur quel que soit l'argument — et le test ne verrait plus rien.
      prisma.payment.findMany({
        where: {
          clubId,
          status: { in: [...COLLECTED_STATUSES] },
          OR: [
            { createdAt: { gte: prevWin.from, lt: prevWin.to } },
            { createdAt: { gte: yearWin.from, lt: yearWin.to } },
          ],
        },
        select: { amount: true, method: true, createdAt: true },
      }),
      prisma.refund.findMany({
        where: {
          clubId,
          OR: [
            { createdAt: { gte: prevWin.from, lt: prevWin.to } },
            { createdAt: { gte: yearWin.from, lt: yearWin.to } },
          ],
        },
        select: { amount: true, method: true, createdAt: true },
      }),
    ]);

    const windowTotal = (w: Window) => {
      let sum = new Prisma.Decimal(0);
      for (const p of refPayments) if (isMoney(p.method) && inWin(w, p.createdAt)) sum = sum.plus(p.amount);
      for (const r of refRefunds) if (isMoney(r.method) && inWin(w, r.createdAt)) sum = sum.minus(r.amount);
      return { collected: sum.toFixed(2) };
    };

    const totals: Record<string, Prisma.Decimal> = {};
    let collected = new Prisma.Decimal(0);
    let refunded = new Prisma.Decimal(0);
    const byDay: Record<string, Prisma.Decimal> = {};
    const dayKey = (d: Date) => DateTime.fromJSDate(d).setZone(club.timezone).toISODate()!;

    // ⚠️ Les trois ventilations ne comptent que l'ARGENT (`isMoney`), pour que leur somme
    // retombe sur `collected` par construction — jamais recalculée à côté.
    const nature = new Tally<SaleNature>();
    const collector = new Tally<string | null>();
    const custom = new Tally<string | null>();

    for (const p of payments) {
      totals[p.method] = (totals[p.method] ?? new Prisma.Decimal(0)).plus(p.amount);
      if (!isMoney(p.method)) continue;
      collected = collected.plus(p.amount);
      byDay[dayKey(p.createdAt)] = (byDay[dayKey(p.createdAt)] ?? new Prisma.Decimal(0)).plus(p.amount);
      nature.add(natureOf(p), p.amount, true);
      collector.add(p.createdByUserId, p.amount, true);
      // Les moyens que le club a baptisés lui-même vivent sous OTHER, leur nom dans `note`.
      if (p.method === 'OTHER') custom.add(p.note, p.amount, true);
    }

    for (const r of refunds) {
      totals[r.method] = (totals[r.method] ?? new Prisma.Decimal(0)).minus(r.amount);
      if (!isMoney(r.method)) continue;
      collected = collected.minus(r.amount);
      refunded = refunded.plus(r.amount);
      byDay[dayKey(r.createdAt)] = (byDay[dayKey(r.createdAt)] ?? new Prisma.Decimal(0)).minus(r.amount);
      // ⚠️ Le remboursement porte la nature de CE QU'IL REMBOURSE, pas une nature à lui.
      // Le compteur de lignes, lui, n'est pas décrémenté : la vente a bien eu lieu.
      if (r.payment) nature.add(natureOf(r.payment), new Prisma.Decimal(0).minus(r.amount), false);
      // ⚠️ Côté personnes, c'est celui qui REND l'argent qui est débité : la page répond
      // « combien chacun a fait entrer, net », au mouvement, comme la caisse.
      collector.add(r.createdByUserId, new Prisma.Decimal(0).minus(r.amount), false);
      if (r.method === 'OTHER') custom.add(null, new Prisma.Decimal(0).minus(r.amount), false);
    }

    const names = await this.collectorNames(collector.entries().map((e) => e.key));

    const totalsByMethod: Record<string, string> = {};
    for (const [m, v] of Object.entries(totals)) totalsByMethod[m] = v.toFixed(2);
    const byDayArr = Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, net: v.toFixed(2) }));

    const byNature: NatureTotal[] = nature.entries().map((e) => ({ nature: e.key, amount: e.amount, count: e.count }));
    const byCollector: CollectorTotal[] = collector.entries().map((e) => ({
      userId: e.key, name: e.key ? names.get(e.key) ?? null : null, amount: e.amount, count: e.count,
    }));
    const customMethods: CustomMethodTotal[] = custom.entries().map((e) => ({ note: e.key, amount: e.amount, count: e.count }));

    return {
      year, month, totalsByMethod,
      collected: collected.toFixed(2), refunded: refunded.toFixed(2),
      byDay: byDayArr, byNature, byCollector, customMethods,
      previous: windowTotal(prevWin),
      lastYear: windowTotal(yearWin),
    };
  }

  /**
   * Ce que le club doit ENCORE : les soldes prépayés non consommés, et le revenu récurrent.
   *
   * ⚠️ Le chiffre comptable est l'ARGENT ENCAISSÉ D'AVANCE (produits constatés d'avance),
   * jamais la valeur de prestation. Un porte-monnaie « 200 € pour 180 € » à moitié consommé,
   * ce sont **90 €** encaissés d'avance et non 100 € : les 20 € de remise n'ont jamais existé
   * en caisse. D'où la formule unique, valable pour les DEUX familles :
   *   payé net × (reste / total)
   * Elle ne consulte JAMAIS le tarif courant du modèle (`PackageTemplate.price`), qui est
   * éditable et se serait appliqué rétroactivement à des carnets vendus à un autre prix. Elle
   * survit aussi aux recharges, qui incrémentent `creditsTotal` ET créent un paiement sur le
   * même carnet, et aux corrections manuelles, qui gardent `reste ≤ total`.
   *
   * ⚠️ Les deux familles ne s'ADDITIONNENT pas : l'une compte des entrées, l'autre des euros
   * de prestation. Seul l'argent encaissé d'avance se totalise.
   */
  async outstandingCommitments(clubId: string, now = new Date()) {
    const packages = await prisma.memberPackage.findMany({
      where: { clubId, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: {
        id: true, userId: true, kind: true, expiresAt: true,
        creditsTotal: true, creditsRemaining: true, amountTotal: true, amountRemaining: true,
      },
    });
    // Encore UTILISABLE, même règle que `package.service.listTemplates` : un solde à zéro
    // n'est plus une dette, c'est une prestation rendue.
    // ⚠️ Un seul idiome de lecture d'un montant dans toute la méthode (`Number(...)`), pour que
    // le filtre et le calcul ne puissent pas juger le même solde différemment.
    const resteCents = (p: { kind: string; creditsRemaining: number | null; amountRemaining: unknown }) =>
      p.kind === 'ENTRIES' ? (p.creditsRemaining ?? 0) : Math.round(Number(p.amountRemaining ?? 0) * 100);
    const vivants = packages.filter((p) => resteCents(p) > 0);

    const [paid, subs] = await Promise.all([
      vivants.length === 0
        ? Promise.resolve([] as { memberPackageId: string | null; _sum: { amount: unknown; refundedAmount: unknown } }[])
        // Ce qui a réellement été payé DANS chaque solde : la vente et toutes ses recharges
        // portent le même `memberPackageId`. Un `groupBy`, jamais une requête par solde.
        : prisma.payment.groupBy({
            by: ['memberPackageId'],
            where: {
              clubId,
              memberPackageId: { in: vivants.map((p) => p.id) },
              status: { in: [...COLLECTED_STATUSES] },
            },
            _sum: { amount: true, refundedAmount: true },
          }),
      prisma.subscription.findMany({
        where: { clubId, status: { in: ['ACTIVE', 'PAST_DUE'] } },
        select: { userId: true, status: true, expiresAt: true, cancelAt: true, periodPriceSnapshot: true, periodMonths: true },
      }),
    ]);

    const payeNet = new Map<string, number>();
    for (const row of paid as { memberPackageId: string | null; _sum: { amount: unknown; refundedAmount: unknown } }[]) {
      if (!row.memberPackageId) continue;
      const brut = Math.round(Number(row._sum.amount ?? 0) * 100);
      const rendu = Math.round(Number(row._sum.refundedAmount ?? 0) * 100);
      payeNet.set(row.memberPackageId, Math.max(0, brut - rendu));
    }

    const EXPIRE_BIENTOT_MS = 30 * 86_400_000;
    let deferredCents = 0;
    let entriesRemaining = 0;
    let walletRemainingCents = 0;
    let soonCount = 0;
    let soonCents = 0;
    const porteurs = new Set<string>();

    for (const p of vivants) {
      porteurs.add(p.userId);
      const entries = p.kind === 'ENTRIES';
      const reste = resteCents(p);
      const total = entries ? (p.creditsTotal ?? 0) : Math.round(Number(p.amountTotal ?? 0) * 100);
      if (entries) entriesRemaining += reste; else walletRemainingCents += reste;

      // `total <= 0` n'arrive qu'en base incohérente — la garde évite un NaN, que Postgres
      // accepterait et qui contaminerait tout le total.
      const part = total > 0 ? Math.min(1, reste / total) : 0;
      const du = Math.round((payeNet.get(p.id) ?? 0) * part);
      deferredCents += du;

      if (p.expiresAt && p.expiresAt.getTime() - now.getTime() <= EXPIRE_BIENTOT_MS) {
        soonCount += 1;
        soonCents += du;
      }
    }

    const actifs = subs.filter((s) => countsInRecurringRevenue(s, now));
    return {
      prepaid: {
        deferredCents,
        entriesRemaining,
        walletRemainingCents,
        holders: porteurs.size,
        expiringSoon: { count: soonCount, deferredCents: soonCents },
      },
      recurring: {
        // ⚠️ `monthlyCentsOf`, jamais la formule recopiée : « Offres & tarifs » annonce le
        // même revenu récurrent, et deux calculs finiraient par diverger.
        monthlyCents: actifs.reduce((s, x) => s + monthlyCentsOf(x), 0),
        activeCount: new Set(actifs.map((s) => s.userId)).size,
        pastDueCount: new Set(subs.filter((s) => s.status === 'PAST_DUE').map((s) => s.userId)).size,
      },
    };
  }

  /** Les taux EN VIGUEUR aujourd'hui, une entrée par nature réglée. */
  async listVatRates(clubId: string, now = new Date()): Promise<{ nature: string; rate: number }[]> {
    const rows = await prisma.clubVatRate.findMany({
      where: { clubId },
      select: { nature: true, rate: true, startsAt: true },
    });
    const grille: VatRateRow[] = rows.map((r) => ({ nature: r.nature, rate: Number(r.rate), startsAt: r.startsAt }));
    return SALE_NATURES
      .map((nature) => ({ nature, rate: rateInForce(grille, nature, now) }))
      .filter((x): x is { nature: SaleNature; rate: number } => x.rate !== null);
  }

  /**
   * Règle les taux du club.
   *
   * ⚠️ CHANGER UN TAUX, C'EST AJOUTER UNE LIGNE — jamais modifier celle en place, sinon on
   * réécrit la TVA du passé et un export déjà remis au comptable change de valeur. La nouvelle
   * ligne prend effet au DÉBUT DU JOUR (fuseau du club) : une correction de saisie faite
   * l'après-midi rattrape ainsi les encaissements du matin, ce qu'un club attend d'un typo
   * corrigé — et le `@@unique(club, nature, startsAt)` fait qu'une deuxième correction le même
   * jour remplace la première au lieu d'empiler deux vérités pour la même journée.
   */
  async setVatRates(clubId: string, rates: { nature: string; rate: number }[], now = new Date()) {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { timezone: true, createdAt: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const connues = new Set<string>(SALE_NATURES);
    for (const r of rates) {
      if (!connues.has(r.nature)) throw new Error('VALIDATION_ERROR');
      if (!isValidVatRate(r.rate)) throw new Error('VALIDATION_ERROR');
    }

    const deja = await prisma.clubVatRate.findMany({ where: { clubId }, select: { nature: true } });
    const dejaRegle = new Set(deja.map((d) => d.nature));
    const aujourdhui = DateTime.fromJSDate(now).setZone(club.timezone).startOf('day').toJSDate();

    for (const r of rates) {
      // ⚠️ LE PREMIER taux d'une nature n'est pas un CHANGEMENT, c'est une DÉCLARATION : il
      // rétroagit à la création du club. Sans ça, un club qui active la TVA le 13 voyait son
      // export du mois sortir « non renseigné » sur tout ce qui précède — vérifié en réel sur
      // la base dev : 61 lignes sur 62. Seule une MODIFICATION ultérieure prend effet au jour
      // même, parce qu'elle, elle change quelque chose.
      const startsAt = dejaRegle.has(r.nature) ? aujourdhui : club.createdAt;
      await prisma.clubVatRate.upsert({
        where: { clubId_nature_startsAt: { clubId, nature: r.nature, startsAt } },
        create: { clubId, nature: r.nature, rate: new Prisma.Decimal(r.rate), startsAt },
        update: { rate: new Prisma.Decimal(r.rate) },
      });
    }
    return this.listVatRates(clubId, now);
  }

  /** Une seule requête pour tous les noms — jamais un `findUnique` par encaisseur. */
  private async collectorNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const real = ids.filter((id): id is string => !!id);
    if (real.length === 0) return new Map();
    const users = await prisma.user.findMany({
      where: { id: { in: real } },
      select: { id: true, firstName: true, lastName: true },
    });
    return new Map(users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.id]));
  }

  /**
   * Export comptable sur [from, to] inclus, fuseau club.
   *
   * Deux formats, pour deux lecteurs :
   * - `journal` : une ligne par écriture (encaissement ou remboursement), avec sa nature, son
   *   taux, son HT et sa TVA. Ce que le comptable garde comme pièce.
   * - `recap` : une ligne par (nature × taux), avec HT / TVA / TTC. Ce qu'il SAISIT.
   *
   * ⚠️ Dialecte EXCEL FR : séparateur `;`, fin de ligne CRLF, BOM UTF-8 en tête. C'est déjà
   * celui de l'export des membres (`frontend/lib/admin/members.ts`) ; l'export comptable était le
   * seul en virgules sans BOM, donc le seul qu'Excel ouvrait en une colonne unique et sans
   * accents. Les deux exports du back-office parlent maintenant la même langue.
   *
   * ⚠️ L'échappement anti-injection de formule est CONSERVÉ (`^[=+\-@\t\r]`) : un CSV s'ouvre
   * dans un tableur, et un nom de payeur est une saisie libre.
   */
  async exportCsv(clubId: string, from: string, to: string, format: 'journal' | 'recap' = 'journal'): Promise<string> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: { timezone: true, vatEnabled: true },
    });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const start = DateTime.fromISO(from, { zone: club.timezone }).startOf('day');
    const end = DateTime.fromISO(to, { zone: club.timezone }).endOf('day');
    if (!start.isValid || !end.isValid) throw new Error('VALIDATION_ERROR');
    const borne = { gte: start.toJSDate(), lt: end.plus({ milliseconds: 1 }).toJSDate() };

    const [payments, refunds, rates] = await Promise.all([
      prisma.payment.findMany({
        where: { clubId, createdAt: borne, status: { in: [...COLLECTED_STATUSES] } },
        orderBy: { createdAt: 'asc' },
        select: {
          createdAt: true, receiptNo: true, method: true, amount: true,
          note: true, ...EXPORT_SELECT,
        },
      }),
      prisma.refund.findMany({
        where: { clubId, createdAt: borne },
        orderBy: { createdAt: 'asc' },
        select: {
          createdAt: true, amount: true, method: true, reason: true,
          payment: { select: { createdAt: true, receiptNo: true, ...EXPORT_SELECT } },
        },
      }),
      club.vatEnabled
        ? prisma.clubVatRate.findMany({ where: { clubId }, select: { nature: true, rate: true, startsAt: true } })
        : Promise.resolve([]),
    ]);

    const grille: VatRateRow[] = rates.map((r) => ({ nature: r.nature, rate: Number(r.rate), startsAt: r.startsAt }));
    const tauxDe = (nature: string, at: Date) => (club.vatEnabled ? rateInForce(grille, nature, at) : null);

    interface Ecriture {
      date: Date; receipt: number | null; sens: string; nature: SaleNature;
      method: string; libelle: string; payeur: string; ttcCents: number;
      rate: number | null; htCents: number; tvaCents: number;
    }
    const ecritures: Ecriture[] = [];

    for (const p of payments) {
      // ⚠️ LE PRÉPAYÉ N'ENTRE PAS DANS L'EXPORT — même règle que « Encaissé net », et ici elle
      // est encore plus dure : la vente du carnet est DÉJÀ une écriture (`PACKAGE_SALE`).
      // Compter aussi sa consommation ferait déclarer deux fois la même recette. Constaté en
      // réel sur la base dev : l'export totalisait 261,50 € là où la page annonçait 91,75 €,
      // l'écart étant exactement le prépayé consommé.
      if (!isMoney(p.method)) continue;
      const nature = natureOf(p);
      const rate = tauxDe(nature, p.createdAt);
      const s = splitVat(Math.round(Number(p.amount) * 100), rate);
      ecritures.push({
        date: p.createdAt, receipt: p.receiptNo, sens: 'Encaissement', nature,
        method: p.method, libelle: p.note ?? '', payeur: payeurDe(p),
        ttcCents: s.grossCents, rate: s.rate, htCents: s.netCents, tvaCents: s.vatCents,
      });
    }

    for (const r of refunds) {
      // Même porte que pour les encaissements : rendre une entrée de carnet ne rend pas d'argent.
      if (!isMoney(r.method)) continue;
      const nature = r.payment ? natureOf(r.payment) : 'OTHER';
      // ⚠️ Le taux d'un remboursement est celui de L'OPÉRATION D'ORIGINE, pas celui du jour où
      // on rembourse : un avoir porte la TVA de la vente qu'il annule. Sans ça, un
      // remboursement fait après un changement de taux ne solderait pas la vente au centime.
      const rate = tauxDe(nature, r.payment?.createdAt ?? r.createdAt);
      const s = splitVat(-Math.round(Number(r.amount) * 100), rate);
      ecritures.push({
        date: r.createdAt, receipt: r.payment?.receiptNo ?? null, sens: 'Remboursement', nature,
        method: r.method, libelle: r.reason ?? '', payeur: payeurDe(r.payment),
        ttcCents: s.grossCents, rate: s.rate, htCents: s.netCents, tvaCents: s.vatCents,
      });
    }
    ecritures.sort((a, b) => a.date.getTime() - b.date.getTime());

    const fmtDate = (d: Date) => DateTime.fromJSDate(d).setZone(club.timezone).toFormat('yyyy-MM-dd HH:mm');
    // Virgule décimale : c'est ce qu'Excel FR lit comme un nombre. Un point en ferait du texte,
    // et aucune somme ne fonctionnerait dans le tableur du comptable.
    const euros = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
    // ⚠️ « pas de taux renseigné » s'ÉCRIT, il ne se devine pas : une cellule vide passerait
    // pour une exonération, alors que c'est une ligne à corriger.
    const taux = (r: number | null) => (r === null ? 'non renseigné' : `${String(r).replace('.', ',')} %`);

    if (format === 'recap') {
      const cle = (e: Ecriture) => `${e.nature} ${e.rate === null ? '' : e.rate}`;
      const groupes = new Map<string, { nature: SaleNature; rate: number | null; ht: number; tva: number; ttc: number; n: number }>();
      for (const e of ecritures) {
        const g = groupes.get(cle(e)) ?? { nature: e.nature, rate: e.rate, ht: 0, tva: 0, ttc: 0, n: 0 };
        g.ht += e.htCents; g.tva += e.tvaCents; g.ttc += e.ttcCents; g.n += 1;
        groupes.set(cle(e), g);
      }
      const rows = [...groupes.values()].sort((a, b) => b.ttc - a.ttc);
      const lignes = rows.map((g) => [
        SALE_NATURE_LABELS[g.nature], taux(g.rate), String(g.n),
        euros(g.ht), euros(g.tva), euros(g.ttc),
      ]);
      // Ligne de total : le comptable doit retrouver l'encaissé de la caisse sans additionner
      // lui-même, et l'écart d'un centime se voit tout de suite.
      lignes.push([
        'TOTAL', '', String(rows.reduce((s, g) => s + g.n, 0)),
        euros(rows.reduce((s, g) => s + g.ht, 0)),
        euros(rows.reduce((s, g) => s + g.tva, 0)),
        euros(rows.reduce((s, g) => s + g.ttc, 0)),
      ]);
      return csvFr(['Nature', 'Taux TVA', 'Écritures', 'Total HT', 'Total TVA', 'Total TTC'], lignes);
    }

    return csvFr(
      ['Date', 'Reçu', 'Sens', 'Nature', 'Moyen', 'Libellé', 'Payeur', 'Montant HT', 'TVA', 'Taux', 'Montant TTC'],
      ecritures.map((e) => [
        fmtDate(e.date), e.receipt == null ? '' : String(e.receipt), e.sens,
        SALE_NATURE_LABELS[e.nature], e.method, e.libelle, e.payeur,
        euros(e.htCents), euros(e.tvaCents), taux(e.rate), euros(e.ttcCents),
      ]),
    );
  }
}
