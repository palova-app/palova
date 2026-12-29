import { advanceSlotWaitlists } from '../waitlist/waitlistAlerts';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { hmToMinutes, alertCoversStart } from './alertWindow';
import { maxBookableInstant, BookingReleaseMode } from '../reservation/booking-window';
import { slotPriceCents, effectiveSlotPriceCents, OffPeakHours, ActivePromo } from '../caisse/pricing';
import { loadActivePromotions } from '../caisse/promotion.service';
import { dispatch } from '../notification/dispatcher';
import { renderClubEmail, brandFromClub } from '../../email/registry';
import { emailTemplates } from '../club/emailTemplate.service';
import { clubAppUrl, formatDateRangeFr } from '../../email/links';
import { EMAIL_CLUB_SELECT } from '../../email/notifications';
import { HOLD_TTL_SECONDS } from '../reservation/holdWindow';
import { bookableCellsWithin, effectiveDurations } from '../reservation/slotGrid';
import { resolveWeeklyHours, WeeklyHours } from '../reservation/openingHours';
import { euroLabel } from '../../utils/money';

/**
 * Alertes « un créneau s'est libéré ».
 *
 * Objet DISTINCT de `MatchAlert` : une alerte de créneau veut acheter un terrain, une alerte
 * de partie veut rejoindre des gens. Pas de fourchette de niveau ici, et la portée est
 * tous-sports. Les QUOTAS sont propres (3 ponctuelles + 2 récurrentes) : un joueur peut avoir
 * ses 3+2 des deux côtés, ce sont deux demandes différentes.
 *
 * docs/superpowers/specs/2026-08-09-alerte-creneau-libere-design.md
 */

export const MAX_ONE_OFF_SLOT_ALERTS = 3;
export const MAX_RECURRING_SLOT_ALERTS = 2;
export const MAX_WINDOW_DAYS = 7;
export const MAX_LEAD_DAYS = 30;
export const MAX_RECURRING_END_DAYS = 365;

export interface OneOffSlotAlertInput {
  recurring?: false;
  date: string; from: string; to: string; // date=YYYY-MM-DD, from/to=HH:mm (heure du club)
}
export interface RecurringSlotAlertInput {
  recurring: true;
  daysOfWeek: number[];      // 1=lundi..7=dimanche (convention Luxon)
  from: string; to: string;  // HH:mm, heure du club
  endsAt?: string | null;    // 'YYYY-MM-DD' optionnelle ; null/absente = sans fin
}
export type SlotAlertInput = OneOffSlotAlertInput | RecurringSlotAlertInput;

export interface SlotAlertDTO {
  id: string; recurring: boolean;
  windowStart: string | null; windowEnd: string | null;
  daysOfWeek: number[]; fromHm: string | null; toHm: string | null; endsAt: string | null;
}

type SlotAlertRow = {
  id: string; recurring: boolean;
  windowStart: Date | null; windowEnd: Date | null;
  daysOfWeek: number[]; fromHm: string | null; toHm: string | null; endsAt: Date | null;
};

const ALERT_SELECT = {
  id: true, recurring: true, windowStart: true, windowEnd: true,
  daysOfWeek: true, fromHm: true, toHm: true, endsAt: true,
} as const;

const toDTO = (a: SlotAlertRow): SlotAlertDTO => ({
  id: a.id, recurring: a.recurring,
  windowStart: a.windowStart ? a.windowStart.toISOString() : null,
  windowEnd: a.windowEnd ? a.windowEnd.toISOString() : null,
  daysOfWeek: a.daysOfWeek, fromHm: a.fromHm, toHm: a.toHm,
  endsAt: a.endsAt ? a.endsAt.toISOString() : null,
});

/** Créneau redevenu libre, tel que le passe un chemin d'annulation. */
export interface FreedSlot {
  resourceId: string;
  startTime: Date;
  endTime: Date;
}

/** Club + tout ce qu'il faut pour brander l'email, prixer les créneaux et juger la fenêtre. */
const NOTIFY_CLUB_SELECT = {
  ...EMAIL_CLUB_SELECT,
  status: true, offPeakHours: true, weeklyHours: true,
  publicBookingDays: true, memberBookingDays: true,
  bookingReleaseMode: true, publicReleaseHour: true, memberReleaseHour: true,
} as const;


/** Clé de déduplication d'une trace : (alerte, terrain, heure de début). */
const hitKey = (alertId: string, resourceId: string, start: Date) =>
  `${alertId}|${resourceId}|${start.getTime()}`;

export class SlotAlertService {
  /** Résout un club ACTIVE + garantit l'adhésion (créée si absente, refus BLOCKED). */
  private async resolveClub(slug: string, userId: string): Promise<{ id: string; timezone: string }> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true, timezone: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const member = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } }, select: { status: true },
    });
    if (member?.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
    if (!member) await prisma.clubMembership.create({ data: { userId, clubId: club.id } });
    return { id: club.id, timezone: club.timezone };
  }

  async create(slug: string, userId: string, input: SlotAlertInput): Promise<SlotAlertDTO> {
    const club = await this.resolveClub(slug, userId);
    return input.recurring
      ? this.createRecurring(club, userId, input)
      : this.createOneOff(club, userId, input);
  }

  private async createOneOff(
    club: { id: string; timezone: string }, userId: string, input: OneOffSlotAlertInput,
  ): Promise<SlotAlertDTO> {
    const start = DateTime.fromISO(`${input.date}T${input.from}`, { zone: club.timezone });
    const end   = DateTime.fromISO(`${input.date}T${input.to}`,   { zone: club.timezone });
    if (!start.isValid || !end.isValid || end <= start) throw new Error('ALERT_WINDOW_INVALID');

    const now = DateTime.now().setZone(club.timezone);
    if (end <= now) throw new Error('ALERT_WINDOW_INVALID');                       // fenêtre déjà passée
    if (end.diff(start, 'days').days > MAX_WINDOW_DAYS) throw new Error('ALERT_WINDOW_INVALID');
    if (start.diff(now, 'days').days > MAX_LEAD_DAYS) throw new Error('ALERT_WINDOW_INVALID');

    const active = await prisma.slotAlert.count({
      where: { userId, clubId: club.id, recurring: false, windowEnd: { gt: new Date() } },
    });
    if (active >= MAX_ONE_OFF_SLOT_ALERTS) throw new Error('SLOT_ALERT_LIMIT_REACHED');

    const created = await prisma.slotAlert.create({
      data: {
        userId, clubId: club.id, recurring: false,
        windowStart: start.toUTC().toJSDate(), windowEnd: end.toUTC().toJSDate(),
      },
      select: ALERT_SELECT,
    });
    return toDTO(created);
  }

  private async createRecurring(
    club: { id: string; timezone: string }, userId: string, input: RecurringSlotAlertInput,
  ): Promise<SlotAlertDTO> {
    const days = [...new Set(input.daysOfWeek)].sort((a, b) => a - b);
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      throw new Error('ALERT_DAYS_INVALID');
    }
    const fromMin = hmToMinutes(input.from), toMin = hmToMinutes(input.to);
    if (fromMin == null || toMin == null || toMin <= fromMin) throw new Error('ALERT_WINDOW_INVALID');

    let endsAt: Date | null = null;
    if (input.endsAt) {
      const end = DateTime.fromISO(input.endsAt, { zone: club.timezone }).endOf('day');
      const now = DateTime.now().setZone(club.timezone);
      if (!end.isValid || end <= now || end.diff(now, 'days').days > MAX_RECURRING_END_DAYS) {
        throw new Error('ALERT_END_DATE_INVALID');
      }
      endsAt = end.toUTC().toJSDate();
    }

    const active = await prisma.slotAlert.count({
      where: { userId, clubId: club.id, recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    });
    if (active >= MAX_RECURRING_SLOT_ALERTS) throw new Error('RECURRING_SLOT_ALERT_LIMIT_REACHED');

    const created = await prisma.slotAlert.create({
      data: { userId, clubId: club.id, recurring: true, daysOfWeek: days, fromHm: input.from, toHm: input.to, endsAt },
      select: ALERT_SELECT,
    });
    return toDTO(created);
  }

  async listMine(slug: string, userId: string): Promise<SlotAlertDTO[]> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const now = new Date();
    const rows = await prisma.slotAlert.findMany({
      where: {
        clubId: club.id, userId,
        OR: [
          { recurring: false, windowEnd: { gt: now } },
          { recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: ALERT_SELECT,
    });
    return rows.map(toDTO);
  }

  async remove(slug: string, userId: string, alertId: string): Promise<{ ok: true }> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    await prisma.slotAlert.deleteMany({ where: { id: alertId, userId, clubId: club.id } });
    return { ok: true };
  }

  /** Purge les alertes expirées (job minute). Une récurrente à `endsAt: null` n'est JAMAIS
   * purgée ici — Prisma exclut naturellement les NULL d'un `lt`. */
  async purgeExpired(): Promise<number> {
    const now = new Date();
    const res = await prisma.slotAlert.deleteMany({
      where: {
        OR: [
          { recurring: false, windowEnd: { lt: now } },
          { recurring: true, endsAt: { lt: now } },
        ],
      },
    });
    return res.count;
  }

  /** Purge les traces dont le créneau date de plus de 30 jours : une récurrente immortelle
   * accumulerait sinon ses traces sans borne. */
  async purgeStaleHits(): Promise<number> {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const res = await prisma.slotAlertHit.deleteMany({ where: { startTime: { lt: cutoff } } });
    return res.count;
  }

  /**
   * Prévient les titulaires d'alertes dont la fenêtre couvre l'un de ces créneaux redevenus
   * libres. UNE notification par destinataire, quel que soit le nombre de créneaux (une
   * annulation de série en libère trente : ça doit rester un message).
   *
   * Quatre filtres :
   *   1. `excludeUserIds` — celui qui vient d'annuler, et le titulaire de la réservation ;
   *   2. il a déjà une réservation (ou une place) sur ce créneau — il ne peut pas être sur
   *      deux terrains à la fois ;
   *   3. le créneau est hors de SA fenêtre de réservation (7 j public / 14 j abonné, réglables) —
   *      ⚠️ ce silence est DÉLIBÉRÉ : la tranche 7-14 j est ce que l'abonné paie. Ne jamais
   *      ajouter de tâche de rattrapage pour les non-abonnés, ce serait annuler son avance ;
   *   4. ce créneau lui a déjà été signalé (trace) — sinon un cycle réservation/annulation
   *      répété harcèlerait les mêmes personnes.
   *
   * Best-effort par destinataire : un envoi qui échoue ne fait pas tomber les autres.
   * Renvoie les userId réellement notifiés.
   */
  async notifyFreedSlots(
    clubId: string,
    slots: FreedSlot[],
    opts?: { excludeUserIds?: Array<string | null | undefined> },
  ): Promise<string[]> {
    const now = new Date();
    const prioritizedSlots = await advanceSlotWaitlists(clubId, slots);
    const future = prioritizedSlots
      .filter((s) => s.startTime.getTime() > now.getTime())
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    if (future.length === 0) return [];

    const club = await prisma.club.findUnique({ where: { id: clubId }, select: NOTIFY_CLUB_SELECT });
    if (!club || club.status !== 'ACTIVE') return [];
    const tz = club.timezone;

    // Terrains encore actifs de CE club : un terrain désactivé n'est pas réservable, l'annoncer
    // enverrait le joueur sur une grille où le créneau n'existe pas.
    const resources = await prisma.resource.findMany({
      where: { id: { in: [...new Set(future.map((s) => s.resourceId))] }, clubId, isActive: true },
      select: {
        id: true, name: true, price: true, offPeakPrice: true,
        // De quoi reconstruire la grille du terrain : horaires (openHour/closeHour ne servent
        // que de repli, cf. resolveWeeklyHours), pas de la grille et durées vendues.
        weeklyHours: true, openHour: true, closeHour: true, slotStepMin: true,
        clubSport: {
          select: { slotStepMin: true, durationsMin: true, sport: { select: { defaultDurationsMin: true } } },
        },
      },
    });
    const byResource = new Map(resources.map((r) => [r.id, r]));

    // ⚠️ On n'annonce QUE des cases de la grille, jamais l'intervalle brut. Un gestionnaire
    // bloque un terrain 8h→20h pour un événement puis annule : l'email offrait « de 08:00 à
    // 20:00, 25 € » — une offre qui n'existe nulle part, avec un lien profond que la grille ne
    // sait pas résoudre. Douze heures redeviennent pourtant bel et bien vendables : on les
    // découpe (cf. `bookableCellsWithin`) au lieu de mentir ou de se taire.
    const clubWeekly = club.weeklyHours as WeeklyHours | null;
    const seenCells = new Set<string>();
    const live: FreedSlot[] = future
      .flatMap((s) => {
        const r = byResource.get(s.resourceId);
        if (!r) return [];
        return bookableCellsWithin({
          startTime: s.startTime, endTime: s.endTime,
          weeklyHours: resolveWeeklyHours(clubWeekly, r.weeklyHours as WeeklyHours | null, r),
          timezone: tz,
          allowedDurationsMin: effectiveDurations(r.clubSport.durationsMin, r.clubSport.sport.defaultDurationsMin),
          resourceStepMin: r.slotStepMin, clubSportStepMin: r.clubSport.slotStepMin,
        }).map((c) => ({ resourceId: s.resourceId, startTime: c.startTime, endTime: c.endTime }));
      })
      // Deux intervalles libérés qui se chevauchent produisent la même case : une seule annonce.
      // Et une case déjà commencée (intervalle à cheval sur l'instant présent) ne s'achète plus.
      .filter((c) => {
        const key = `${c.resourceId}|${c.startTime.getTime()}`;
        if (seenCells.has(key) || c.startTime.getTime() <= now.getTime()) return false;
        seenCells.add(key);
        return true;
      })
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    if (live.length === 0) return [];

    const minStart = live[0].startTime;
    const maxEnd = live.reduce((acc, s) => (s.endTime > acc ? s.endTime : acc), live[0].endTime);

    // UNE seule requête d'alertes, élargie par un OR (même raison que `matchAndNotify` : deux
    // requêtes casseraient les mocks Prisma, qui renvoient la même valeur quel que soit
    // l'argument). Le SQL dégrossit ; `alertCoversStart` tranche créneau par créneau (Prisma ne
    // sait comparer ni un jour de semaine ni une heure murale).
    const clubAlerts = await prisma.slotAlert.findMany({
      where: {
        clubId,
        OR: [
          { recurring: false, windowEnd: { gte: minStart } },
          { recurring: true, OR: [{ endsAt: null }, { endsAt: { gte: minStart } }] },
        ],
      },
      select: {
        id: true, userId: true, recurring: true, windowStart: true, windowEnd: true,
        daysOfWeek: true, fromHm: true, toHm: true, endsAt: true,
      },
    });
    if (clubAlerts.length === 0) return [];

    // FILTRE 1 — l'auteur de l'annulation et le titulaire de la réservation.
    const excluded = new Set((opts?.excludeUserIds ?? []).filter((v): v is string => !!v));
    const alerts = clubAlerts.filter((a) => !excluded.has(a.userId));
    if (alerts.length === 0) return [];

    // Couples (alerte, créneau) retenus par la fenêtre de l'alerte — le créneau doit y
    // COMMENCER (sa durée n'entre pas en compte, cf. `alertCoversStart`).
    let pairs = alerts.flatMap((a) =>
      live.filter((s) => alertCoversStart(a, s.startTime, tz)).map((s) => ({ alert: a, slot: s })),
    );
    if (pairs.length === 0) return [];

    // A waitlist proposal already informed this player about the same slot.
    const waitlistNotices = await prisma.waitlistRequest.findMany({ where: {
      clubId, matchId: null, notifiedAt: { not: null },
      userId: { in: [...new Set(pairs.map(p => p.alert.userId))] },
      startTime: { in: pairs.map(p => p.slot.startTime) },
    }, select: { userId: true, startTime: true, resourceIds: true } });
    pairs = pairs.filter(p => !(waitlistNotices ?? []).some(w => w.userId === p.alert.userId
      && w.startTime.getTime() === p.slot.startTime.getTime()
      && (!w.resourceIds.length || w.resourceIds.includes(p.slot.resourceId))));
    if (!pairs.length) return [];

    // FILTRE 4 — traces déjà posées (une requête large, filtrage exact en mémoire).
    const hits = await prisma.slotAlertHit.findMany({
      where: {
        alertId: { in: [...new Set(pairs.map((p) => p.alert.id))] },
        resourceId: { in: [...new Set(pairs.map((p) => p.slot.resourceId))] },
        startTime: { in: [...new Set(pairs.map((p) => p.slot.startTime))] },
      },
      select: { alertId: true, resourceId: true, startTime: true },
    });
    const seen = new Set(hits.map((h) => hitKey(h.alertId, h.resourceId, h.startTime)));
    pairs = pairs.filter((p) => !seen.has(hitKey(p.alert.id, p.slot.resourceId, p.slot.startTime)));
    if (pairs.length === 0) return [];

    // Membres ACTIVE seulement, et on récupère au passage `isSubscriber` (filtre 3).
    const userIds = [...new Set(pairs.map((p) => p.alert.userId))];
    const memberships = await prisma.clubMembership.findMany({
      where: { clubId, status: 'ACTIVE', userId: { in: userIds } },
      select: { userId: true, isSubscriber: true },
    });
    const subscriber = new Map(memberships.map((m) => [m.userId, m.isSubscriber]));
    pairs = pairs.filter((p) => subscriber.has(p.alert.userId));
    if (pairs.length === 0) return [];

    // FILTRE 3 — fenêtre de réservation. Les deux instants limites sont calculés UNE fois
    // (abonné / non-abonné), pas par destinataire.
    const nowLocal = DateTime.now().setZone(tz);
    const mode = club.bookingReleaseMode as BookingReleaseMode;
    const maxForSubscriber = maxBookableInstant(nowLocal, club.memberBookingDays, mode, club.memberReleaseHour);
    const maxForPublic = maxBookableInstant(nowLocal, club.publicBookingDays, mode, club.publicReleaseHour);
    pairs = pairs.filter((p) => {
      const limit = subscriber.get(p.alert.userId) ? maxForSubscriber : maxForPublic;
      return DateTime.fromJSDate(p.slot.startTime).setZone(tz) <= limit;
    });
    if (pairs.length === 0) return [];

    // FILTRE 2 — déjà pris sur ce créneau, comme titulaire OU comme participant. Une requête,
    // recoupée créneau par créneau (un joueur pris à 19h reste candidat pour celui de 21h).
    const holdCutoff = new Date(Date.now() - HOLD_TTL_SECONDS * 1000);
    const busyRows = await prisma.reservation.findMany({
      where: {
        resource: { clubId },
        OR: [{ status: 'CONFIRMED' }, { status: 'PENDING', createdAt: { gt: holdCutoff } }],
        startTime: { lt: maxEnd },
        endTime: { gt: minStart },
        AND: [{ OR: [{ userId: { in: userIds } }, { participants: { some: { userId: { in: userIds } } } }] }],
      },
      select: { userId: true, startTime: true, endTime: true, participants: { select: { userId: true } } },
    });
    const busy = (userId: string, slot: FreedSlot) => busyRows.some((r) =>
      (r.userId === userId || r.participants.some((p) => p.userId === userId))
      && r.startTime < slot.endTime && r.endTime > slot.startTime);
    pairs = pairs.filter((p) => !busy(p.alert.userId, p.slot));
    if (pairs.length === 0) return [];

    // Traces AVANT l'envoi : mieux vaut un message perdu qu'un message répété en boucle.
    await prisma.slotAlertHit.createMany({
      data: pairs.map((p) => ({ alertId: p.alert.id, resourceId: p.slot.resourceId, startTime: p.slot.startTime })),
      skipDuplicates: true,
    });

    // Prix effectif de chaque créneau retenu : tarif creux + promotions du jour. Une requête de
    // promo par date locale distincte — une annulation de série sur 30 semaines en fera 30, une
    // seule fois, dans un chemin best-effort : on préfère ça à un prix qui ment.
    const kept = [...new Map(pairs.map((p) => [`${p.slot.resourceId}|${p.slot.startTime.getTime()}`, p.slot])).values()];
    const promosByDate = new Map<string, ActivePromo[]>();
    for (const key of new Set(kept.map((s) => DateTime.fromJSDate(s.startTime).setZone(tz).toFormat('yyyy-MM-dd')))) {
      promosByDate.set(key, await loadActivePromotions(clubId, key));
    }
    const priceOf = (slot: FreedSlot): number => {
      const r = byResource.get(slot.resourceId)!;
      const base = slotPriceCents(
        club.offPeakHours as OffPeakHours | null, slot.startTime, slot.endTime, tz,
        Math.round(Number(r.price) * 100),
        r.offPeakPrice == null ? null : Math.round(Number(r.offPeakPrice) * 100),
      );
      const dateKey = DateTime.fromJSDate(slot.startTime).setZone(tz).toFormat('yyyy-MM-dd');
      return effectiveSlotPriceCents(base, promosByDate.get(dateKey) ?? [], slot.resourceId, slot.startTime, slot.endTime, tz).priceCents;
    };

    // Un message par destinataire, portant SES créneaux (le plus proche en vedette).
    const byUser = new Map<string, FreedSlot[]>();
    for (const p of pairs) {
      const list = byUser.get(p.alert.userId) ?? [];
      if (!list.some((s) => s.resourceId === p.slot.resourceId && s.startTime.getTime() === p.slot.startTime.getTime())) {
        list.push(p.slot);
      }
      byUser.set(p.alert.userId, list);
    }

    const brand = brandFromClub(club);
    const override = await emailTemplates.getOverride(club.id, 'slot.alert');
    const users = await prisma.user.findMany({
      where: { id: { in: [...byUser.keys()] } },
      select: { id: true, firstName: true, email: true },
    });

    const notified: string[] = [];
    for (const u of users) {
      if (!u.email) continue;
      const mine = (byUser.get(u.id) ?? []).sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
      if (mine.length === 0) continue;
      const first = mine[0];
      const terrain = byResource.get(first.resourceId)!.name;
      const dateLabel = formatDateRangeFr(first.startTime, first.endTime, tz);
      const prix = euroLabel(priceOf(first));
      const others = mine.length - 1;
      const phraseAutres = others === 0
        ? ''
        : others === 1
          ? 'Un autre créneau s\'est libéré en même temps.'
          : `${others} autres créneaux se sont libérés en même temps.`;
      // Lien direct vers le tunnel quand il n'y a qu'un créneau (la grille pré-ouvre la
      // confirmation sur `?resource=&start=`) ; sinon la grille seule, il y a un choix à faire.
      const url = mine.length === 1
        ? clubAppUrl(club.slug, `/reserver?resource=${first.resourceId}&start=${first.startTime.toISOString()}`)
        : clubAppUrl(club.slug, '/reserver');

      const mail = renderClubEmail('slot.alert', {
        prenom: u.firstName, terrain, date: dateLabel, prix,
        club: club.name, phrase_autres: phraseAutres, lien: url,
      }, brand, override);

      try {
        await dispatch({
          userId: u.id, clubId: club.id, category: 'MY_GAMES', type: 'slot.alert',
          title: 'Un créneau s\'est libéré',
          body: `${terrain} — ${dateLabel}, ${prix}.${phraseAutres ? ` ${phraseAutres}` : ''}`,
          url, data: { resourceId: first.resourceId, startTime: first.startTime.toISOString(), count: mine.length },
          email: { to: u.email, subject: mail.subject, html: mail.html, text: mail.text },
        });
        notified.push(u.id);
      } catch (err) {
        console.error('[notifyFreedSlots] envoi destinataire échoué', { userId: u.id, err });
      }
    }
    return notified;
  }
}
