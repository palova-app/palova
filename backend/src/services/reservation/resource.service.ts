import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { COURTS_DIR } from '../../utils/uploads';
import { invalidateClubAvailability } from './availabilityCache';
import { validateWeeklyHoursInput } from './openingHours';

interface CreateResourceParams {
  clubId: string;
  clubSportId: string;
  name: string;
  attributes?: Prisma.InputJsonValue;
  price: number;
  offPeakPrice?: number | null;
  openHour?: number;
  closeHour?: number;
  slotStepMin?: number | null;
  /** Horaires propres au terrain ; null/absent = il suit ceux du club. */
  weeklyHours?: unknown;
}

interface UpdateResourceParams {
  name?: string;
  attributes?: Prisma.InputJsonValue;
  price?: number;
  offPeakPrice?: number | null;
  openHour?: number;
  closeHour?: number;
  slotStepMin?: number | null;
  description?: string | null;
  sponsorId?: string | null;
  photoUrl?: string | null;
  /** Objet = horaires propres au terrain ; null = revenir à ceux du club. */
  weeklyHours?: unknown;
}

/** Valide les horaires/tarif. Lève VALIDATION_ERROR si invalide. */
function validateHoursAndPrice(open: number, close: number, price: number): void {
  if (!Number.isInteger(open) || !Number.isInteger(close) || open < 0 || close > 24 || open >= close) {
    throw new Error('VALIDATION_ERROR');
  }
  if (typeof price !== 'number' || isNaN(price) || price <= 0) {
    throw new Error('VALIDATION_ERROR');
  }
}

/** Tarif heures creuses, si fourni (non null), doit être un nombre > 0. null = pas de remise. */
function validateOffPeak(v?: number | null): void {
  if (v === undefined || v === null) return;
  if (typeof v !== 'number' || isNaN(v) || v <= 0) throw new Error('VALIDATION_ERROR');
}

/** Le pas du créneau, si fourni, doit être un multiple de 15 entre 15 et 240. */
function validateSlotStep(step?: number | null): void {
  if (step === undefined || step === null) return;
  if (!Number.isInteger(step) || step < 15 || step > 240 || step % 15 !== 0) {
    throw new Error('VALIDATION_ERROR');
  }
}

/** Description de fiche : trim, 400 car. max, vide → null. undefined → undefined (champ non touché). */
function validateDescription(v?: string | null): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const trimmed = v.trim();
  if (trimmed.length > 400) throw new Error('VALIDATION_ERROR');
  return trimmed || null;
}

/** Supprime best-effort un fichier de photo de terrain uploadé (jamais une URL externe). */
function deleteUploadedCourtPhoto(photoUrl: string | null | undefined): void {
  if (photoUrl?.startsWith('/uploads/courts/')) {
    fs.promises.unlink(path.join(COURTS_DIR, path.basename(photoUrl))).catch(() => {});
  }
}

/** Ordre d'affichage stocké dans attributes.sortOrder (0 par défaut). */
function sortOrderOf(attributes: unknown): number {
  const v = (attributes as { sortOrder?: unknown } | null)?.sortOrder;
  return typeof v === 'number' ? v : 0;
}

/**
 * Trie une liste de ressources par sortOrder, puis par id (stable et immuable).
 * Le tiebreak NE DOIT PAS porter sur `name` : pour deux ressources à égalité de sortOrder
 * (valeur manquante = 0 par défaut), renommer l'une d'elles changerait son rang alphabétique
 * et la ferait sauter de ligne au rechargement — l'édition semble alors ne pas avoir marché.
 */
export function bySortOrder<T extends { attributes: unknown; id: string }>(a: T, b: T): number {
  return sortOrderOf(a.attributes) - sortOrderOf(b.attributes) || a.id.localeCompare(b.id);
}

/**
 * DTO d'une ressource côté admin (type client : AdminResource). Projection UNIQUE, partagée par
 * la liste, la création et la modification : le client type les trois réponses pareil et peut
 * pousser celle d'une création dans sa liste sans refetch (wizard d'onboarding). Une route qui
 * renverrait la ligne brute lui rendrait une ressource sans `clubSport`, qui casse à la lecture.
 */
const RESOURCE_ADMIN_SELECT = {
  id: true, name: true, attributes: true, isActive: true,
  price: true, offPeakPrice: true, openHour: true, closeHour: true, slotStepMin: true, weeklyHours: true,
  photoUrl: true, description: true, sponsorId: true,
  clubSport: { select: { id: true, slotStepMin: true, durationsMin: true, sport: { select: { key: true, name: true, resourceNoun: true, defaultSlotStepMin: true, defaultDurationsMin: true, surfaces: true, hasLighting: true, soldWhole: true } } } },
} satisfies Prisma.ResourceSelect;

export class ResourceService {
  /** Liste toutes les ressources d'un club (y compris désactivées), ordre manuel. */
  async listClubResources(clubId: string) {
    const resources = await prisma.resource.findMany({
      where: { clubId },
      select: RESOURCE_ADMIN_SELECT,
    });
    return resources.sort(bySortOrder);
  }

  /** Réordonne les ressources d'un club selon la liste d'ids fournie. */
  async reorderResources(clubId: string, orderedIds: string[]) {
    const resources = await prisma.resource.findMany({
      where: { clubId },
      select: { id: true, attributes: true },
    });
    const byId = new Map(resources.map((r) => [r.id, r]));
    // Tous les ids doivent appartenir au club (sinon 404, on ne divulgue pas).
    for (const id of orderedIds) {
      if (!byId.has(id)) throw new Error('RESOURCE_NOT_FOUND');
    }
    await prisma.$transaction(
      orderedIds.map((id, i) =>
        prisma.resource.update({
          where: { id },
          data: { attributes: { ...(byId.get(id)!.attributes as Record<string, unknown>), sortOrder: i } as Prisma.InputJsonValue },
        }),
      ),
    );
  }

  /** Vérifie qu'un clubSport appartient bien au club. */
  private async assertClubSport(clubSportId: string, clubId: string) {
    const cs = await prisma.clubSport.findUnique({ where: { id: clubSportId }, select: { clubId: true } });
    if (!cs || cs.clubId !== clubId) throw new Error('CLUB_SPORT_NOT_FOUND');
  }

  /** Vérifie qu'un sponsor appartient bien au club (fiche vitrine). */
  private async assertSponsorOwnership(sponsorId: string, clubId: string): Promise<void> {
    const sponsor = await prisma.sponsor.findUnique({ where: { id: sponsorId }, select: { clubId: true } });
    if (!sponsor || sponsor.clubId !== clubId) throw new Error('SPONSOR_NOT_FOUND');
  }

  async createResource(params: CreateResourceParams) {
    const name = (params.name ?? '').trim();
    if (!name) throw new Error('VALIDATION_ERROR');

    await this.assertClubSport(params.clubSportId, params.clubId);

    const openHour = params.openHour ?? 8;
    const closeHour = params.closeHour ?? 22;
    validateHoursAndPrice(openHour, closeHour, params.price);
    validateOffPeak(params.offPeakPrice);
    validateSlotStep(params.slotStepMin);

    // Nouveau terrain ajouté en fin de liste (sortOrder = nombre actuel).
    const sortOrder = await prisma.resource.count({ where: { clubId: params.clubId } });

    return prisma.resource.create({
      data: {
        clubId: params.clubId,
        clubSportId: params.clubSportId,
        name,
        attributes: { ...((params.attributes as Record<string, unknown>) ?? {}), sortOrder } as Prisma.InputJsonValue,
        price: params.price,
        offPeakPrice: params.offPeakPrice ?? null,
        openHour,
        closeHour,
        slotStepMin: params.slotStepMin ?? null,
        // Un terrain neuf hérite du club par défaut : `null` est l'état normal, pas un manque.
        weeklyHours: (validateWeeklyHoursInput(params.weeklyHours) ?? Prisma.DbNull) as Prisma.InputJsonValue,
      },
      select: RESOURCE_ADMIN_SELECT,
    });
  }

  /** Modifie une ressource en vérifiant qu'elle appartient bien au club. */
  async updateResource(resourceId: string, clubId: string, params: UpdateResourceParams) {
    const resource = await prisma.resource.findUnique({ where: { id: resourceId } });
    // 404 plutôt que 403 si autre club : ne pas divulguer l'existence.
    if (!resource || resource.clubId !== clubId) throw new Error('RESOURCE_NOT_FOUND');

    const openHour = params.openHour ?? resource.openHour;
    const closeHour = params.closeHour ?? resource.closeHour;
    const price = params.price ?? Number(resource.price);
    validateHoursAndPrice(openHour, closeHour, price);
    validateOffPeak(params.offPeakPrice);
    validateSlotStep(params.slotStepMin);

    if (params.name !== undefined && !params.name.trim()) throw new Error('VALIDATION_ERROR');

    const description = validateDescription(params.description);
    // Validé AVANT l'écriture ; `null` explicite = le terrain revient aux horaires du club.
    const weeklyHours = params.weeklyHours !== undefined
      ? validateWeeklyHoursInput(params.weeklyHours)
      : undefined;

    if (params.sponsorId !== undefined && params.sponsorId !== null) {
      await this.assertSponsorOwnership(params.sponsorId, clubId);
    }

    if (params.photoUrl !== undefined && params.photoUrl !== resource.photoUrl) {
      deleteUploadedCourtPhoto(resource.photoUrl);
    }

    const updated = await prisma.resource.update({
      where: { id: resourceId },
      data: {
        ...(params.name !== undefined ? { name: params.name.trim() } : {}),
        ...(params.attributes !== undefined ? { attributes: params.attributes } : {}),
        ...(params.price !== undefined ? { price: params.price } : {}),
        ...(params.offPeakPrice !== undefined ? { offPeakPrice: params.offPeakPrice } : {}),
        ...(params.openHour !== undefined ? { openHour: params.openHour } : {}),
        ...(params.closeHour !== undefined ? { closeHour: params.closeHour } : {}),
        ...(params.slotStepMin !== undefined ? { slotStepMin: params.slotStepMin } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(params.sponsorId !== undefined ? { sponsorId: params.sponsorId } : {}),
        ...(params.photoUrl !== undefined ? { photoUrl: params.photoUrl } : {}),
        ...(weeklyHours !== undefined
          ? { weeklyHours: (weeklyHours ?? Prisma.DbNull) as Prisma.InputJsonValue } : {}),
      },
      select: RESOURCE_ADMIN_SELECT,
    });

    // Invalidation ciblée. La règle : ce qui change la GRILLE elle-même purge tout de suite,
    // ce qui ne change que sa décoration attend le TTL de 2 s.
    //  - les 3 champs de fiche : le ⓘ apparaît/disparaît sans attendre ;
    //  - `weeklyHours` : détachement ou rattachement d'un terrain ;
    //  - `slotStepMin` : le pas commande QUELS créneaux existent (cf. effectiveSlotStep) ;
    //  - `openHour`/`closeHour` : ils ne sont plus la source des horaires, mais restent le
    //    REPLI de `resolveWeeklyHours` — sur une base pas encore remplie, ce sont eux qui
    //    bornent la grille.
    // ⚠️ Le prix en est volontairement absent : il n'étiquette la grille que pour l'affichage
    // (le prix facturé est recalculé à la tenue de place), et purger à chaque retouche de tarif
    // ruinerait le micro-cache au rush de minuit. Un test garde cette exclusion.
    if (params.description !== undefined || params.sponsorId !== undefined
        || params.photoUrl !== undefined || params.weeklyHours !== undefined
        || params.slotStepMin !== undefined
        || params.openHour !== undefined || params.closeHour !== undefined) {
      invalidateClubAvailability(clubId);
    }

    return updated;
  }

  /**
   * Supprime définitivement une ressource. Refuse (RESOURCE_HAS_RESERVATIONS) si elle est
   * référencée par une réservation ou une série récurrente (FK onDelete: Restrict côté base) :
   * dans ce cas, le club doit la désactiver (isActive=false) plutôt que la supprimer.
   */
  async deleteResource(resourceId: string, clubId: string) {
    const resource = await prisma.resource.findUnique({ where: { id: resourceId } });
    // 404 plutôt que 403 si autre club : ne pas divulguer l'existence.
    if (!resource || resource.clubId !== clubId) throw new Error('RESOURCE_NOT_FOUND');

    // Toute référence (quel que soit le statut) bloque la suppression au niveau base.
    const [reservations, series] = await Promise.all([
      prisma.reservation.count({ where: { resourceId } }),
      prisma.reservationSeries.count({ where: { resourceId } }),
    ]);
    if (reservations > 0 || series > 0) throw new Error('RESOURCE_HAS_RESERVATIONS');

    deleteUploadedCourtPhoto(resource.photoUrl);
    await prisma.resource.delete({ where: { id: resourceId } });
  }

  async setResourceActive(resourceId: string, clubId: string, isActive: boolean) {
    const resource = await prisma.resource.findUnique({ where: { id: resourceId } });
    if (!resource || resource.clubId !== clubId) throw new Error('RESOURCE_NOT_FOUND');

    const updated = await prisma.resource.update({ where: { id: resourceId }, data: { isActive }, select: RESOURCE_ADMIN_SELECT });
    // Un terrain qui entre ou sort de la grille : le changement de disponibilité le plus
    // visible qui soit (la grille ne montre que les terrains actifs, cf. getClubAvailability).
    invalidateClubAvailability(clubId);
    return updated;
  }

  /** Détail public d'une ressource active (fiche vitrine + page de réservation). */
  async getPublicResource(resourceId: string) {
    const resource = await prisma.resource.findUnique({
      where: { id: resourceId },
      select: {
        id: true, name: true, attributes: true, price: true, offPeakPrice: true, openHour: true, closeHour: true, isActive: true,
        photoUrl: true, description: true,
        sponsor: { select: { name: true, logoUrl: true, linkUrl: true } },
        club: { select: { slug: true, name: true, timezone: true, status: true, accentColor: true } },
        clubSport: { select: { durationsMin: true, sport: { select: { key: true, name: true, resourceNoun: true, defaultDurationsMin: true } } } },
      },
    });
    if (!resource || !resource.isActive || resource.club.status !== 'ACTIVE') throw new Error('RESOURCE_NOT_FOUND');
    return resource;
  }

  /**
   * Galerie « Nos installations » de la vitrine /club : TOUS les terrains actifs du club,
   * avec ou sans fiche (le composant appelant décide de l'affichage du repli sans photo) —
   * jamais filtré sur la présence d'une fiche, une vitrine décrit les installations réelles.
   */
  async listPublicResources(slug: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');

    const resources = await prisma.resource.findMany({
      where: { clubId: club.id, isActive: true },
      select: {
        id: true, name: true, attributes: true, price: true, offPeakPrice: true,
        photoUrl: true, description: true,
        sponsor: { select: { name: true, logoUrl: true, linkUrl: true } },
        clubSport: { select: { sport: { select: { key: true, name: true } } } },
      },
    });

    return resources.sort(bySortOrder).map((r) => ({
      id: r.id, name: r.name, attributes: r.attributes, price: r.price, offPeakPrice: r.offPeakPrice,
      photoUrl: r.photoUrl, description: r.description, sponsor: r.sponsor,
      sport: r.clubSport.sport,
    }));
  }
}
