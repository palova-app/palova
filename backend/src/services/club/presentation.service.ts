import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { CLUB_PHOTOS_DIR } from '../../utils/uploads';
import { sanitizeExternalLinkUrl } from '../../utils/url';

export const MAX_CLUB_PHOTOS = 12;

/** Catalogue fermé des équipements « Sur place » — miroir front : frontend/lib/clubShowcase.ts. */
export const AMENITY_KEYS = ['bar', 'shop', 'lockers', 'parking', 'rental', 'terrace', 'wifi', 'coaching'] as const;

/** Filtre les clés inconnues, déduplique et réordonne selon le catalogue. */
export function normalizeAmenities(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const set = new Set(input.filter((k): k is string => typeof k === 'string'));
  return AMENITY_KEYS.filter((k) => set.has(k));
}

/** Palette fermée pour les services NOMMÉS par le club — aucune ne doublonne les 8 icônes
 *  du catalogue (cup/cart/shower/parking/racket/parasol/wifi/whistle), sinon deux services
 *  différents porteraient le même glyphe dans la même rangée. Miroir front : lib/clubShowcase. */
export const CUSTOM_AMENITY_ICONS = ['star', 'trophy', 'ball', 'users', 'flag', 'camera', 'ticket', 'clock', 'bolt', 'sun', 'indoor', 'home'] as const;
export const DEFAULT_CUSTOM_AMENITY_ICON = 'star';

/** Mêmes bornes que les moyens d'encaissement nommés — « Sur place » est une rangée de puces
 *  lisibles, pas un inventaire. */
export const MAX_CUSTOM_AMENITIES = 6;
export const MAX_CUSTOM_AMENITY_LEN = 24;

export interface CustomAmenity { label: string; icon: string }

/**
 * Valide/normalise les services nommés par le club : trim, espaces réduits, tronqué à
 * MAX_CUSTOM_AMENITY_LEN, vides jetés, icône hors palette ramenée au repli, dédoublonnage
 * SANS tenir compte de la casse ni des accents (« Sauna » et « sauna » sont le même service),
 * plafonné en nombre. Ordre d'ajout conservé.
 */
export function normalizeCustomAmenities(input: unknown): CustomAmenity[] {
  if (!Array.isArray(input)) return [];
  const out: CustomAmenity[] = [];
  const seen = new Set<string>();
  for (const v of input) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const raw = (v as { label?: unknown }).label;
    if (typeof raw !== 'string') continue;
    const label = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_CUSTOM_AMENITY_LEN).trim();
    if (!label) continue;
    const key = label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const icon = (v as { icon?: unknown }).icon;
    out.push({
      label,
      icon: typeof icon === 'string' && (CUSTOM_AMENITY_ICONS as readonly string[]).includes(icon) ? icon : DEFAULT_CUSTOM_AMENITY_ICON,
    });
    if (out.length >= MAX_CUSTOM_AMENITIES) break;
  }
  return out;
}

function normFoundedYear(v: number | null): number | null {
  if (v === null) return null;
  if (!Number.isInteger(v) || v < 1900 || v > new Date().getFullYear() + 1) throw new Error('VALIDATION_ERROR');
  return v;
}

/**
 * Réseaux du club (« Nous suivre » sur la page Le club). L'ORDRE du registre est l'ordre
 * d'affichage : un club qui saisit Ten'Up avant Facebook ne doit pas voir sa rangée changer
 * d'ordre d'un club à l'autre. ⚠️ Miroir client des clés : `frontend/lib/club/socialLinks.ts`,
 * gardé aligné par un test qui LIT ce fichier.
 */
export const SOCIAL_KINDS = ['facebook', 'instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'tenup', 'website'] as const;
export type SocialKind = typeof SOCIAL_KINDS[number];
export interface SocialLink { kind: SocialKind; url: string }

/** Liste propre : réseaux connus, un lien par réseau, http(s) seulement, ordre du registre.
 *  Une adresse saisie sans protocole (« facebook.com/monclub ») reçoit `https://`. */
export function normalizeSocialLinks(input: unknown): SocialLink[] {
  if (!Array.isArray(input)) return [];
  const byKind = new Map<SocialKind, string>();
  for (const raw of input) {
    const kind = (raw as { kind?: unknown })?.kind;
    if (!SOCIAL_KINDS.includes(kind as SocialKind) || byKind.has(kind as SocialKind)) continue;
    let url = String((raw as { url?: unknown }).url ?? '').trim();
    if (!url) continue;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
    const safe = sanitizeExternalLinkUrl(url);
    if (safe) byKind.set(kind as SocialKind, safe);
  }
  return SOCIAL_KINDS.filter((k) => byKind.has(k)).map((k) => ({ kind: k, url: byKind.get(k)! }));
}

const PHOTO_SELECT = { id: true, url: true, caption: true, sortOrder: true } as const;

function deleteUploadedPhoto(url: string | null | undefined): void {
  if (url?.startsWith('/uploads/club-photos/')) {
    fs.promises.unlink(path.join(CLUB_PHOTOS_DIR, path.basename(url))).catch(() => {});
  }
}

export class PresentationService {
  /** Présentation publique d'un club ACTIF : texte, contact, horaires, galerie triée. */
  async getPublic(slug: string) {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: {
        id: true, status: true, presentationText: true, coverImageUrl: true,
        address: true, city: true, latitude: true, longitude: true,
        contactPhone: true, contactEmail: true, openingHoursText: true,
        foundedYear: true, amenities: true, customAmenities: true, socialLinks: true,
      },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const photos = await prisma.clubPhoto.findMany({
      where: { clubId: club.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: PHOTO_SELECT,
    });
    const { id: _id, status: _status, ...pub } = club;
    // Colonne Json : re-normalisée à la lecture, le DTO sort toujours typé (et non pas JsonValue).
    return { ...pub, customAmenities: normalizeCustomAmenities(club.customAmenities), socialLinks: normalizeSocialLinks(club.socialLinks), photos };
  }

  /** Vue admin (par clubId, sans gate ACTIVE — le club édite même suspendu). */
  async getAdmin(clubId: string) {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: { presentationText: true, contactPhone: true, contactEmail: true, openingHoursText: true, coverImageUrl: true, foundedYear: true, amenities: true, customAmenities: true, socialLinks: true },
    });
    const photos = await prisma.clubPhoto.findMany({
      where: { clubId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: PHOTO_SELECT,
    });
    return { ...club, customAmenities: normalizeCustomAmenities(club.customAmenities), socialLinks: normalizeSocialLinks(club.socialLinks), photos };
  }

  async updateText(clubId: string, data: {
    presentationText?: string | null; contactPhone?: string | null; contactEmail?: string | null;
    openingHoursText?: string | null; foundedYear?: number | null; amenities?: string[];
    customAmenities?: unknown; socialLinks?: unknown;
  }) {
    const norm = (v: string | null | undefined) => (v === undefined ? undefined : (v?.trim() || null));
    await prisma.club.update({
      where: { id: clubId },
      data: {
        ...(data.presentationText !== undefined ? { presentationText: norm(data.presentationText) } : {}),
        ...(data.contactPhone !== undefined ? { contactPhone: norm(data.contactPhone) } : {}),
        ...(data.contactEmail !== undefined ? { contactEmail: norm(data.contactEmail) } : {}),
        ...(data.openingHoursText !== undefined ? { openingHoursText: norm(data.openingHoursText) } : {}),
        ...(data.foundedYear !== undefined ? { foundedYear: normFoundedYear(data.foundedYear) } : {}),
        ...(data.amenities !== undefined ? { amenities: normalizeAmenities(data.amenities) } : {}),
        // Le normalizer rend un CustomAmenity[] typé (DTO + tests) ; Prisma veut un InputJsonValue,
        // que la forme objet ne satisfait pas faute d'index signature — d'où le pont explicite.
        ...(data.customAmenities !== undefined ? { customAmenities: normalizeCustomAmenities(data.customAmenities) as unknown as Prisma.InputJsonValue } : {}),
        ...(data.socialLinks !== undefined ? { socialLinks: normalizeSocialLinks(data.socialLinks) as unknown as Prisma.InputJsonValue } : {}),
      },
    });
    return this.getAdmin(clubId);
  }

  async addPhoto(clubId: string, url: string, caption?: string) {
    const count = await prisma.clubPhoto.count({ where: { clubId } });
    if (count >= MAX_CLUB_PHOTOS) throw new Error('PHOTO_LIMIT_REACHED');
    return prisma.clubPhoto.create({
      data: { clubId, url, caption: caption?.trim() || null, sortOrder: count },
      select: PHOTO_SELECT,
    });
  }

  async updatePhoto(clubId: string, id: string, data: { caption?: string | null; sortOrder?: number }) {
    const found = await prisma.clubPhoto.findUnique({ where: { id }, select: { clubId: true } });
    if (!found || found.clubId !== clubId) throw new Error('PHOTO_NOT_FOUND');
    return prisma.clubPhoto.update({
      where: { id },
      data: {
        ...(data.caption !== undefined ? { caption: data.caption?.trim() || null } : {}),
        ...(typeof data.sortOrder === 'number' ? { sortOrder: data.sortOrder } : {}),
      },
      select: PHOTO_SELECT,
    });
  }

  async removePhoto(clubId: string, id: string) {
    const found = await prisma.clubPhoto.findUnique({ where: { id }, select: { clubId: true, url: true } });
    if (!found || found.clubId !== clubId) throw new Error('PHOTO_NOT_FOUND');
    deleteUploadedPhoto(found.url);
    await prisma.clubPhoto.delete({ where: { id } });
  }
}
