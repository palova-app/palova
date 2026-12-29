import { DateTime } from 'luxon';
import etag from 'etag'; // le module qu'Express utilise lui-même : format d'ETag identique
import { prisma } from '../../db/prisma';
import { bySortOrder } from './resource.service';
import { classifySlot, effectiveSlotPriceCents, OffPeakHours, ActivePromo } from '../caisse/pricing';
import { loadActivePromotions } from '../caisse/promotion.service';
import { HOLD_EXPIRY_MINUTES } from './holdWindow';
import { cachedClubAvailability } from './availabilityCache';
import { WeeklyHours, dayHours, dayBounds, resolveWeeklyHours } from './openingHours';
import { effectiveSlotStep } from './slotGrid';

export interface TimeSlot {
  startTime: string;
  endTime: string;
  available: boolean;
  price: string;    // prix du créneau (tarif creux si entièrement en heures creuses, remise déduite)
  offPeak: boolean; // true si le créneau est ENTIÈREMENT en heures creuses
  originalPrice?: string; // prix normal (avant promo), présent seulement si remisé
  promoName?: string;     // nom de la promo appliquée, présent seulement si remisé
}

interface SlotResource {
  id: string;
  price: unknown;          // Prisma.Decimal
  offPeakPrice: unknown | null;
  /** Pas propre au terrain ; `null` = celui du sport-de-club, sinon la durée pleine. */
  slotStepMin?: number | null;
  clubSport?: { slotStepMin?: number | null };
}

interface ActiveWindow { startTime: Date; endTime: Date }

/** Filtre « réservation qui occupe le créneau » : CONFIRMED, ou hold PENDING récent. */
function activeReservationWhere(now: number) {
  const holdExpiryCutoff = new Date(now - HOLD_EXPIRY_MINUTES * 60 * 1000);
  return {
    OR: [
      { status: 'CONFIRMED' as const },
      { status: 'PENDING' as const, createdAt: { gt: holdExpiryCutoff } },
    ],
  };
}

/**
 * Grille de créneaux d'UN terrain — pur (aucun I/O), partagé par la lecture
 * terrain-seul et la lecture club (qui a déjà chargé réservations, club et promos).
 * `promos` est déjà filtré sur la date (cf. loadActivePromotions) ; liste vide =
 * aucun surcoût (on saute effectiveSlotPriceCents, chemin chaud du rush de minuit).
 *
 * ⚠️ Jumeau en LECTURE de `slotGrid.slotGridError` (écriture) : même origine (les horaires
 * du JOUR, via `openingHours`), même pas (`effectiveSlotStep`, la SEULE autorité), même
 * borne. Les deux doivent rester d'accord — ce qui n'est pas affiché ne doit pas être
 * réservable, et réciproquement.
 */
export function buildSlotsForHours(
  resource: SlotResource,
  tz: string,
  offPeak: OffPeakHours | null,
  dayStartLocal: DateTime,
  durationMinutes: number,
  reservations: ActiveWindow[],
  promos: ActivePromo[],
  weekly: WeeklyHours,
): TimeSlot[] {
  const bounds = dayBounds(dayStartLocal, dayHours(weekly, dayStartLocal.weekday));
  if (!bounds) return []; // jour non déclaré = fermé, grille vide

  const open = bounds.open.toUTC();
  const close = bounds.close.toUTC();
  const baseCents = Math.round(Number(resource.price) * 100);
  const offCents = resource.offPeakPrice != null ? Math.round(Number(resource.offPeakPrice) * 100) : null;

  const stepMinutes = effectiveSlotStep(resource.slotStepMin, resource.clubSport?.slotStepMin, durationMinutes);

  const slots: TimeSlot[] = [];
  let cursor = open;
  while (cursor.plus({ minutes: durationMinutes }) <= close) {
    const slotEndDt = cursor.plus({ minutes: durationMinutes });
    const slotStart = cursor.toJSDate();
    const slotEnd = slotEndDt.toJSDate();

    const hasConflict = reservations.some(
      (r) => r.startTime < slotEnd && r.endTime > slotStart,
    );

    // classifySlot UNE seule fois par créneau : le prix normal en découle directement
    // (slotPriceCents refaisait la même marche luxon en interne → 2× le travail
    // CPU sur le chemin le plus chaud du backend).
    const offPeakSlot = classifySlot(offPeak, slotStart, slotEnd, tz) === 'OFF_PEAK';
    const normalCents = offPeakSlot && offCents != null ? offCents : baseCents;

    // Promotions datées : le meilleur prix remisé remplace le prix normal (jamais à
    // la hausse). Aucune promo active → on saute le calcul (zéro surcoût CPU).
    let priceCents = normalCents;
    let promoName: string | undefined;
    if (promos.length > 0) {
      const eff = effectiveSlotPriceCents(normalCents, promos, resource.id, slotStart, slotEnd, tz);
      priceCents = eff.priceCents;
      promoName = eff.promoName;
    }

    slots.push({
      startTime: cursor.toISO()!,
      endTime: slotEndDt.toISO()!,
      available: !hasConflict,
      price: (priceCents / 100).toFixed(2),
      offPeak: offPeakSlot,
      ...(priceCents < normalCents ? { originalPrice: (normalCents / 100).toFixed(2), promoName } : {}),
    });

    // On avance du PAS de la grille, plus de la durée : sans pas réglé les deux sont égaux
    // et les créneaux s'enchaînent (8h, 9h30, 11h… pour 1h30) ; avec un pas de 30 min les
    // départs s'échelonnent (8h, 8h30, 9h…) et les créneaux se chevauchent.
    // ⚠️ Le décalage part de `cursor`, donc de l'ouverture — MÊME origine que le modulo de
    // `slotGridError`, qui décide ce qui est réservable.
    cursor = cursor.plus({ minutes: stepMinutes });
  }

  return slots;
}

/** DTO terrain de la grille — extrait pour ne pas le recopier sur le chemin « journée fermée ». */
function toResourceDTO(r: {
  id: string; name: string; attributes: unknown; price: unknown; offPeakPrice: unknown;
  photoUrl: string | null; description: string | null; sponsorId: string | null;
  clubSport: { id: string; sport: { key: string; name: string } };
}) {
  return {
    id: r.id, name: r.name, attributes: r.attributes, price: r.price, offPeakPrice: r.offPeakPrice,
    sport: r.clubSport.sport, clubSportId: r.clubSport.id,
    hasProfile: !!(r.photoUrl || r.description || r.sponsorId),
  };
}

export class AvailabilityService {
  /**
   * Disponibilités des terrains actifs d'un club (vue planning joueur).
   * `clubSportId` (optionnel) restreint à un sport — la page Réserver charge chaque
   * sport avec sa propre durée. Absent = tous les terrains (comportement historique).
   * Coût constant : 4 requêtes SQL quel que soit le nombre de terrains (club,
   * terrains, réservations groupées, promotions) — c'était 2 + 2×terrains avant.
   */
  async getClubAvailability(clubId: string, date: string, durationMinutes: number, clubSportId?: string) {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: { timezone: true, offPeakHours: true, weeklyHours: true },
    });
    const tz = club.timezone;
    const offPeak = club.offPeakHours as OffPeakHours | null;
    const clubWeekly = club.weeklyHours as WeeklyHours | null;

    const dayStartLocal = DateTime.fromISO(date, { zone: tz }).startOf('day');
    if (!dayStartLocal.isValid) throw new Error('INVALID_DATE');

    const resources = (await prisma.resource.findMany({
      where: { clubId, isActive: true, ...(clubSportId ? { clubSportId } : {}) },
      select: {
        id: true, name: true, attributes: true, price: true, offPeakPrice: true,
        // openHour/closeHour ne sont plus la source des horaires : ils ne servent QUE de repli
        // quand rien n'a encore été réglé (cf. resolveWeeklyHours).
        weeklyHours: true, openHour: true, closeHour: true,
        // Pas de la grille : terrain d'abord, sport-de-club ensuite (cf. effectiveSlotStep).
        slotStepMin: true,
        photoUrl: true, description: true, sponsorId: true,
        clubSport: { select: { id: true, slotStepMin: true, sport: { select: { key: true, name: true } } } },
      },
    })).sort(bySortOrder);
    if (resources.length === 0) return [];

    // Horaires effectifs du JOUR, terrain par terrain — résolus une seule fois : ils servent
    // à la fois à borner la requête de réservations et à construire chaque grille.
    const weeklyByResource = new Map<string, WeeklyHours>(
      resources.map((r) => [r.id, resolveWeeklyHours(clubWeekly, r.weeklyHours as WeeklyHours | null, r)]),
    );
    const boundsByResource = new Map<string, { open: DateTime; close: DateTime } | null>(
      resources.map((r) => [
        r.id,
        dayBounds(dayStartLocal, dayHours(weeklyByResource.get(r.id)!, dayStartLocal.weekday)),
      ]),
    );

    // UNE requête de réservations pour TOUS les terrains, sur l'union des fenêtres du JOUR,
    // puis regroupement par terrain en mémoire. Aucun terrain ouvert ce jour-là → rien à
    // interroger, et la journée est vide pour tout le monde.
    const openBounds = [...boundsByResource.values()]
      .filter((b): b is { open: DateTime; close: DateTime } => b !== null);
    if (openBounds.length === 0) {
      return resources.map((r) => ({ resource: toResourceDTO(r), slots: [] }));
    }
    // Réduction plutôt que DateTime.min/max : leur signature variadique rend `undefined`,
    // que TypeScript ne sait pas écarter alors que la liste est ici forcément non vide.
    const windowStart = openBounds
      .reduce((acc, b) => (b.open < acc ? b.open : acc), openBounds[0]!.open).toUTC().toJSDate();
    const windowEnd = openBounds
      .reduce((acc, b) => (b.close > acc ? b.close : acc), openBounds[0]!.close).toUTC().toJSDate();

    const active = await prisma.reservation.findMany({
      where: {
        resourceId: { in: resources.map((r) => r.id) },
        ...activeReservationWhere(Date.now()),
        startTime: { lt: windowEnd },
        endTime: { gt: windowStart },
      },
      select: { resourceId: true, startTime: true, endTime: true },
    });

    const byResource = new Map<string, ActiveWindow[]>();
    for (const r of active) {
      const list = byResource.get(r.resourceId);
      if (list) list.push(r); else byResource.set(r.resourceId, [r]);
    }

    // Promotions actives du club chargées UNE fois pour toute la grille (filtrage
    // par terrain/fenêtre horaire fait dans effectiveSlotPriceCents, en mémoire).
    const promos = await loadActivePromotions(clubId, date);

    return resources.map((r) => ({
      resource: toResourceDTO(r),
      slots: buildSlotsForHours(
        r, tz, offPeak, dayStartLocal, durationMinutes,
        byResource.get(r.id) ?? [], promos, weeklyByResource.get(r.id)!,
      ),
    }));
  }

  /**
   * Lecture par slug servie par le micro-cache (TTL court + single-flight) : c'est
   * l'endpoint public que la page Réserver martèle au rush de minuit. Sur un hit,
   * zéro requête SQL (la résolution slug→club vit dans le calcul mis en cache).
   */
  /**
   * Réponse HTTP de la grille, **déjà sérialisée et déjà étiquetée**, mise en cache telle
   * quelle. Sur un hit, il ne reste plus qu'à écrire des octets.
   *
   * Pourquoi pas `res.json(objet)` : le profil CPU du 2026-08-08 (75 s de martèlement sur
   * `/availability`) place `stringify` d'Express en tête des postes applicatifs — ~13 % du
   * temps total, devant Prisma (8 %) et loin devant notre propre code (2,4 %) — et Express
   * hache en plus le corps pour fabriquer l'ETag (~4 %). Sur un hit de cache, ces deux
   * travaux refaisaient à l'identique, pour chacun des centaines de rafraîchisseurs du rush
   * de minuit, ce qui avait déjà été fait pour le premier d'entre eux.
   *
   * L'ETag est calculé par le même module que celui d'Express : même format, donc les clients
   * qui le renvoient obtiennent un 304 exactement comme avant.
   */
  async getClubAvailabilityResponseBySlug(
    slug: string, date: string, durationMinutes: number, clubSportId?: string,
  ): Promise<{ json: string; etag: string }> {
    return cachedClubAvailability(
      `${slug}|${date}|${durationMinutes}|${clubSportId ?? ''}`,
      async () => {
        const club = await prisma.club.findUnique({
          where: { slug },
          select: { id: true, status: true },
        });
        if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
        const json = JSON.stringify(
          await this.getClubAvailability(club.id, date, durationMinutes, clubSportId),
        );
        // `weak: true` : c'est ce qu'Express pose lui-même sur ses réponses (`W/"…"`). Même
        // module, mêmes options → l'en-tête est identique à celui d'avant, et les clients qui
        // gardent l'ancien ETag continuent d'obtenir leur 304.
        return { clubId: club.id, payload: { json, etag: etag(json, { weak: true }) } };
      },
    );
  }
}
