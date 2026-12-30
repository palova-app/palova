import { Prisma } from '@prisma/client';
import { cashUiFlags } from '../cashUi';
import { accessControlEnabled } from '../access/accessControl.service';
import bcrypt from 'bcrypt';
import { normalizeRefereeDefaults } from '../tournamentDraw/refereeDefaults';
import { randomUUID } from 'crypto';
import { GUEST_EMAIL_DOMAIN, guestEmail } from '../../utils/guests';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { bySortOrder } from '../reservation/resource.service';
import { OffPeakHours } from '../caisse/pricing';
import { validateWeeklyHoursInput, alertHourBounds, resolveWeeklyHours, type WeeklyHours } from '../reservation/openingHours';
import { invalidateClubAvailability } from '../reservation/availabilityCache';
import { normalizeBookingQuotas } from '../reservation/quotas';
import { NO_MAIL_DOMAIN } from '../../email/noMail';
import { RatingService, UserLevel } from '../rating/rating.service';
import { namedTier, MIN_RANKED_MATCHES, LEVEL_SPORT_KEY } from '../rating/level';
import { distinctOpponents, MIN_DISTINCT_OPPONENTS } from '../rating/variety';
import { computeResultStats, ResultStats } from '../rating/resultStats';
import { resolvePreferredSportKey } from '../rating/preferredSport';
import { geocodeAddress, haversineKm } from '../platform/geo.service';
import { siretIsValidFormat, checkSiret } from '../platform/siret.service';
import { LEGAL_SOCLE_SELECT, LEGAL_SOCLE_WHERE, clubLegalComplete } from './legalSocle';
import { LEGAL_VERSIONS } from '../../content/legalVersions';
import { sendMail } from '../../email/mailer';
import { buildNewClubEmail } from '../../email/templates/clubLifecycle';
import { demoBannerFor, DemoBannerInfo } from '../prospectDemo/banner';
import { DEMO_EMAIL_DOMAIN, isDemoSlug } from '../prospectDemo/markers';
import { PUBLIC_DEMO_SLUG } from '../prospectDemo/demoView';
import { demoPasswordsFromEnv } from '../prospectDemo/passwords';
import { PALOVA_BRAND } from '../../email/templates/layout';
import { clubAppUrl, platformAsset } from '../../email/links';
import { coveringWhere, countsInRecurringRevenue, monthlyCentsOf } from '../subscription/subscriptionPeriod';

/** Valide/normalise les plages d'heures creuses (plusieurs par jour). null → efface (tout en pleines). */
function normalizeOffPeakHours(input: OffPeakHours | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (input === null || input === undefined) return Prisma.DbNull;
  if (typeof input !== 'object') throw new Error('VALIDATION_ERROR');
  const out: OffPeakHours = {};
  for (const [k, v] of Object.entries(input)) {
    const day = Number(k);
    if (!Number.isInteger(day) || day < 1 || day > 7 || !Array.isArray(v)) throw new Error('VALIDATION_ERROR');
    const ranges = v.map((r) => {
      const start = Number(r?.start), end = Number(r?.end);
      const startMin = r?.startMin != null ? Number(r.startMin) : 0;
      const endMin   = r?.endMin   != null ? Number(r.endMin)   : 0;
      const isIntInRange = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
      if (!isIntInRange(start, 0, 24) || !isIntInRange(end, 0, 24) ||
          !isIntInRange(startMin, 0, 59) || !isIntInRange(endMin, 0, 59)) throw new Error('VALIDATION_ERROR');
      const s = start * 60 + startMin, e = end * 60 + endMin;
      if (s < 0 || e > 24 * 60 || s >= e) throw new Error('VALIDATION_ERROR');
      return { start, startMin, end, endMin, s, e };
    }).sort((a, b) => a.s - b.s);
    // Les plages d'un même jour ne doivent pas se chevaucher.
    for (let i = 1; i < ranges.length; i++) {
      if (ranges[i].s < ranges[i - 1].e) throw new Error('VALIDATION_ERROR');
    }
    if (ranges.length) out[day] = ranges.map(({ start, startMin, end, endMin }) => ({ start, startMin, end, endMin }));
  }
  if (Object.keys(out).length === 0) return Prisma.DbNull;
  return out as unknown as Prisma.InputJsonValue;
}

/** Nombre max de membres renvoyés par la recherche d'annuaire (le front en affiche 8 ; marge pour les joueurs exclus). */
const MEMBER_SEARCH_LIMIT = 10;

/** Moyens d'encaissement standards proposés en 1 clic au comptoir (sous-ensemble de PaymentMethod). */
const QUICK_PAYMENT_METHODS = ['CASH', 'CARD', 'VOUCHER', 'CHEQUE', 'TRANSFER', 'MEMBER'] as const;

/** Valide/normalise la liste des moyens standards : sous-ensemble autorisé, dédoublonné, ordre conservé. */
export function normalizeQuickPaymentMethods(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const allowed = new Set<string>(QUICK_PAYMENT_METHODS);
  const out: string[] = [];
  for (const v of input) {
    if (typeof v === 'string' && allowed.has(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Nombre et longueur max des moyens nommés par le club — la caisse doit rester une rangée de
 *  boutons lisibles, pas un catalogue. */
/**
 * Plafond d'un import de fichier adhérents. Le plus gros club de France tourne autour de
 * 2 000 licenciés : au-delà, c'est un mauvais fichier, pas un gros club — et une requête qui
 * tiendrait la connexion trop longtemps. Le club peut scinder son fichier, l'import étant
 * idempotent (une ligne déjà importée se rattache au lieu de créer un doublon).
 */
export const MEMBER_IMPORT_MAX_ROWS = 2500;

export const MAX_CUSTOM_PAYMENT_METHODS = 6;
export const MAX_CUSTOM_PAYMENT_METHOD_LEN = 24;

/**
 * Valide/normalise les moyens NOMMÉS par le club : trim, vides jetés, tronqués à
 * MAX_CUSTOM_PAYMENT_METHOD_LEN, dédoublonnés SANS tenir compte de la casse ni des accents
 * (« Carte cadeau » et « carte cadeau » sont le même moyen — deux boutons identiques au
 * comptoir seraient impossibles à départager), plafonnés en nombre. Ordre conservé.
 */
export function normalizeCustomPaymentMethods(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of input) {
    if (typeof v !== 'string') continue;
    const label = v.trim().replace(/\s+/g, ' ').slice(0, MAX_CUSTOM_PAYMENT_METHOD_LEN).trim();
    if (!label) continue;
    const key = label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= MAX_CUSTOM_PAYMENT_METHODS) break;
  }
  return out;
}

/** Clés de sections du Club-house configurables par le club (ordre + visibilité).
 *  `kiosk` = le kiosque « À la une » (les annonces), repositionnable comme les autres.
 *  `events`/`reservations` remplacent l'ancienne clé unique `agenda` (scindée le 2026-07-28) —
 *  voir l'alias de compatibilité dans normalizeClubHouseSections.
 *  ⚠️ `top` (podium « Top du mois ») a été retirée le 2026-08-11 : elle survit dans les configs
 *  stockées, où elle est désormais rejetée comme clé inconnue (donc simplement ignorée, puis
 *  effacée à la première sauvegarde). Rien à migrer. */
const CLUB_HOUSE_SECTION_KEYS = ['kiosk', 'matches', 'events', 'reservations', 'ranking', 'offers', 'clubCard', 'sponsors'] as const;

/** Valide/normalise la config des sections du Club-house. null/invalide → DbNull (= ordre
 *  adaptatif par défaut). Clé inconnue rejetée, doublon ignoré (1re occurrence gagne),
 *  clés connues manquantes complétées en fin (visibles) — SAUF `kiosk`, ajouté EN TÊTE
 *  quand il manque, pour que les clubs personnalisés avant l'arrivée de la clé gardent le
 *  kiosque en haut. La config stockée est toujours complète. `offers` est toujours persisté
 *  visible:true (son affichage réel dépend de `Club.showOffersPublicly`, pas de ce drapeau —
 *  seule sa position dans l'ordre vient d'ici). L'ancienne clé `agenda` (avant la scission du
 *  2026-07-28 en `events`+`reservations`) est acceptée en lecture et se déplie EN PLACE en ces
 *  deux clés, toutes deux héritant de sa position et de sa visibilité — sans quoi une config
 *  déjà personnalisée verrait `agenda` rejetée comme clé inconnue et les deux nouvelles
 *  sections repartiraient en fin de liste.
 *  Miroir lecture : frontend/lib/club/clubhouse.ts (resolveSections, fullSectionSettings). */
export function normalizeClubHouseSections(input: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (!Array.isArray(input)) return Prisma.DbNull;
  const allowed = new Set<string>(CLUB_HOUSE_SECTION_KEYS);
  const expanded: unknown[] = [];
  for (const e of input) {
    const key = (e as { key?: unknown } | null)?.key;
    if (key === 'agenda') {
      const visible = (e as { visible?: unknown }).visible !== false;
      expanded.push({ key: 'events', visible }, { key: 'reservations', visible });
    } else {
      expanded.push(e);
    }
  }
  const seen = new Set<string>();
  const out: { key: string; visible: boolean }[] = [];
  for (const e of expanded) {
    const key = (e as { key?: unknown } | null)?.key;
    if (typeof key !== 'string' || !allowed.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, visible: key === 'offers' ? true : (e as { visible?: unknown }).visible !== false });
  }
  if (out.length === 0) return Prisma.DbNull;
  // Kiosque absent (config antérieure à la clé) → en tête, visible : l'ordre historique est préservé.
  if (!seen.has('kiosk')) { out.unshift({ key: 'kiosk', visible: true }); seen.add('kiosk'); }
  for (const key of CLUB_HOUSE_SECTION_KEYS) if (!seen.has(key)) out.push({ key, visible: true });
  return out as unknown as Prisma.InputJsonValue;
}

/** Vitesse d'auto-défilement du kiosque « À la une » (secondes). 0 = manuel (pas de
 *  défilement auto) ; sinon borné à 3..20 s. Miroir front : AnnouncementKiosk. */
export function normalizeKioskSeconds(input: number): number {
  if (!Number.isFinite(input) || input <= 0) return 0;
  return Math.min(20, Math.max(3, Math.round(input)));
}

/** Transforme un nom en slug URL (minuscules, tirets, sans accents). Miroir : frontend/lib/slug.ts — garder les deux synchronisés. */
export function slugify(input: string): string {
  return input
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // enlève les accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
}

/**
 * Libellés de sous-domaine interdits comme slug de club (hôtes plateforme / techniques).
 * Un cert TLS on-demand est autorisé pour l'adresse de tout club (audit superadmin §9) : ces mots
 * doivent rester libres pour une future page technique, même si rien n'y répond aujourd'hui.
 */
export const RESERVED_SLUGS = new Set([
  'www', 'app', 'api', 'superadmin',
  'admin', 'status', 'mail', 'support', 'aide', 'blog', 'cdn', 'docs',
]);

/**
 * Catalogues FERMÉS de personnalisation visuelle — miroir de front lib/theme/theme.ts
 * (BACKGROUND_TINTS et TITLE_FONTS). Une valeur inconnue est ignorée à l'écriture, jamais
 * écrite en base : le front ne sait dessiner que ces jeux-là.
 */
export const CLUB_BACKGROUND_TINTS = ['brume', 'sable', 'neige', 'sauge', 'lavande', 'terre', 'ardoise'] as const;
export const CLUB_TITLE_FONTS = ['sport', 'classique', 'neon', 'ronde'] as const;
export const CLUB_TAGLINE_MAX = 60;

/** Motifs de fermeture du site — miroir de CLÉ (pas de texte) du registre frontend
 *  `lib/access/closedSite.ts`, qui porte les libellés. Le backend n'a aucun texte à connaître : il
 *  stocke ce que le club a écrit, et une valeur de motif inconnue est ignorée à l'écriture. */
export const CLUB_CLOSED_REASONS = ['COMING_SOON', 'MAINTENANCE', 'SEASONAL'] as const;
export const CLUB_CLOSED_BADGE_MAX = 24;
export const CLUB_CLOSED_MESSAGE_MAX = 200;

/** Select partagé par listClubSports et applySportsBatch (même forme de sortie). */
const CLUB_SPORT_SELECT = {
  id: true, slotStepMin: true, durationsMin: true,
  sport: { select: { id: true, key: true, name: true, resourceNoun: true, defaultDurationsMin: true, surfaces: true, hasLighting: true } },
  // Ce qui RETIENT le sport : il ne se retire que vide (cf. attachSportBlockers).
  _count: { select: { resources: true, tournaments: true, clubEvents: true } },
};

/** Ce qui retient un sport activé. Tout à zéro = il peut être retiré. */
export interface ClubSportBlockers {
  resources: number;
  tournaments: number;
  events: number;
  series: number;
}

/** Le peu que `attachSportBlockers` a besoin de lire sur une ligne de ClubSport. */
interface CountedClubSport {
  id: string;
  _count?: { resources: number; tournaments: number; clubEvents: number };
}

/** Client Prisma ou client de transaction — `attachSportBlockers` sert les deux. */
type SeriesCounter = Prisma.TransactionClient;

/**
 * Complète des lignes ClubSport avec ce qui les RETIENT, pour que l'écran sache quoi offrir.
 *
 * ⚠️ Les séries d'animations ne peuvent PAS venir du `_count` : `ClubEventSeries.clubSportId`
 * est une colonne NUE — aucune relation Prisma, donc aucune FK. C'est le seul dépendant que la
 * base ne rattraperait pas, et un `removable` qui l'oublierait serait un mensonge.
 * ⚠️ UNE requête pour tout le club, jamais une par sport.
 */
async function attachSportBlockers<T extends CountedClubSport>(
  clubId: string, rows: T[], client: SeriesCounter,
): Promise<(Omit<T, '_count'> & { blockers: ClubSportBlockers; removable: boolean })[]> {
  const grouped = await client.clubEventSeries.groupBy({
    by: ['clubSportId'], where: { clubId }, _count: { _all: true },
  });
  const seriesBySport = new Map((grouped ?? []).map((g) => [g.clubSportId, g._count._all]));

  return rows.map((row) => {
    const { _count, ...rest } = row;
    const blockers: ClubSportBlockers = {
      resources: _count?.resources ?? 0,
      tournaments: _count?.tournaments ?? 0,
      events: _count?.clubEvents ?? 0,
      series: seriesBySport.get(row.id) ?? 0,
    };
    const total = blockers.resources + blockers.tournaments + blockers.events + blockers.series;
    return { ...rest, blockers, removable: total === 0 };
  });
}

interface CreateClubParams {
  ownerId: string;
  name: string;
  slug?: string;
  address?: string;
  city?: string;
  timezone?: string;
  siret?: string;
  ownerPhone?: string;
  acceptSaasTerms?: boolean;
}

export class ClubService {
  private ratingService = new RatingService();

  /** Clubs où l'utilisateur est STAFF (`ClubMember`, jamais `ClubMembership`) — gating UX du
   *  back-office et routage post-connexion. Point de passage unique : `GET /me/clubs` et les
   *  4 réponses d'authentification (login, verify-email ×2, reset-password) l'appellent, pour
   *  ne jamais refaire au client un aller-retour qu'on vient de faire côté serveur. */
  async listManagedClubs(userId: string) {
    const memberships = await prisma.clubMember.findMany({
      where: { userId },
      select: {
        role: true,
        club: { select: { id: true, slug: true, name: true, accentColor: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({ clubId: m.club.id, slug: m.club.slug, name: m.club.name, role: m.role, accentColor: m.club.accentColor }));
  }

  /** Crée un club et rattache l'auteur comme OWNER (transaction). */
  async createClub(params: CreateClubParams) {
    const name = (params.name ?? '').trim();
    if (!name) throw new Error('VALIDATION_ERROR');

    const slug = slugify(params.slug?.trim() || name);
    if (!slug) throw new Error('VALIDATION_ERROR');
    if (RESERVED_SLUGS.has(slug)) throw new Error('SLUG_RESERVED');

    const siret = (params.siret ?? '').trim();
    const ownerPhone = (params.ownerPhone ?? '').trim();
    if (!siret || !siretIsValidFormat(siret)) throw new Error('SIRET_INVALID');
    if (!ownerPhone) throw new Error('VALIDATION_ERROR');

    // Contrat SaaS : la case « J'accepte les CGV Palova (incluant l'annexe de
    // sous-traitance des données) » est obligatoire en self-service.
    if (params.acceptSaasTerms !== true) throw new Error('CGV_NOT_ACCEPTED');

    // Vérification API d'État HORS transaction. null = API injoignable → club « non vérifié ».
    const siretCheck = await checkSiret(siret);
    if (siretCheck) {
      if (!siretCheck.exists) throw new Error('SIRET_NOT_FOUND');
      if (!siretCheck.active) throw new Error('SIRET_INACTIVE');
    }

    // Géocodage HORS transaction (réseau) ; null si indisponible.
    const geo = await geocodeAddress({ address: params.address, city: params.city });

    let club;
    try {
      // Isolation Serializable : sans contrainte DB entre clubs.slug et club_slug_aliases,
      // un ReadCommitted laisserait un changeClubSlug concurrent interposer un alias que
      // ce createClub lirait comme absent. Serializable détecte la dépendance de lecture.
      club = await serializableTx(async (tx) => {
        // Un ancien alias d'un club reste réservé à vie : aucun nouveau club ne peut le revendiquer.
        // Vérification DANS la transaction pour éviter la race TOCTOU avec changeClubSlug.
        const reserved = await tx.clubSlugAlias.findUnique({ where: { slug }, select: { slug: true } });
        if (reserved) throw new Error('SLUG_TAKEN');

        const created = await tx.club.create({
          data: {
            slug,
            name,
            address: params.address?.trim() || '',
            city: params.city?.trim() || null,
            timezone: params.timezone || 'Europe/Paris',
            // ⚠️ Explicite, jamais laissé au défaut de colonne (qui vaut `true` pour ne pas
            // éteindre les clubs existants à la migration) : un club neuf est en préparation.
            // Le gérant publie quand il a fini, depuis l'assistant ou Réglages → Visibilité.
            sitePublished: false,
            siret,
            contactPhone: ownerPhone,
            ...(siretCheck ? { siretVerifiedAt: new Date(), siretLegalName: siretCheck.legalName } : {}),
            ...(geo ? { latitude: geo.latitude, longitude: geo.longitude, region: geo.region, department: geo.department, departmentCode: geo.departmentCode, postalCode: geo.postalCode } : {}),
          },
        });
        await tx.clubMember.create({ data: { userId: params.ownerId, clubId: created.id, role: 'OWNER' } });
        await tx.user.update({ where: { id: params.ownerId }, data: { phone: ownerPhone } });
        await tx.legalAcceptance.create({
          data: {
            userId: params.ownerId, clubId: created.id, document: 'CGV_SAAS',
            version: LEGAL_VERSIONS.CGV_SAAS, context: 'club_create',
          },
        });
        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new Error('SLUG_TAKEN');
      }
      throw err;
    }

    // Notification superadmin APRÈS commit, best-effort (un échec SMTP n'annule jamais la création).
    await this.notifyNewClub(club, { ownerId: params.ownerId, siret, ownerPhone, verified: !!siretCheck, legalName: siretCheck?.legalName ?? null })
      .catch((e) => console.error('[club] notif nouveau club échouée', (e as Error).message));

    return club;
  }

  /** Prévient tous les superadmins qu'un club a été créé en self-service (email best-effort). */
  private async notifyNewClub(
    club: { id: string; slug: string; name: string; city: string | null },
    ctx: { ownerId: string; siret: string; ownerPhone: string; verified: boolean; legalName: string | null },
  ): Promise<void> {
    const [owner, admins] = await Promise.all([
      prisma.user.findUnique({ where: { id: ctx.ownerId }, select: { firstName: true, lastName: true, email: true } }),
      prisma.user.findMany({ where: { isSuperAdmin: true, deletedAt: null }, select: { email: true } }),
    ]);
    const recipients = admins.map((a) => a.email).filter(Boolean) as string[];
    if (!recipients.length) return;
    const mail = buildNewClubEmail({
      clubName: club.name,
      clubUrl: clubAppUrl(club.slug),
      city: club.city,
      ownerName: `${owner?.firstName ?? ''} ${owner?.lastName ?? ''}`.trim(),
      ownerEmail: owner?.email ?? '',
      ownerPhone: ctx.ownerPhone,
      siret: ctx.siret,
      legalName: ctx.legalName,
      verified: ctx.verified,
      url: platformAsset('/superadmin/clubs'),
      brand: PALOVA_BRAND,
    });
    await Promise.all(
      recipients.map((to) =>
        sendMail({ to, subject: mail.subject, html: mail.html, text: mail.text })
          .catch((e) => console.error('[club] email nouveau club échoué pour', to, (e as Error).message)),
      ),
    );
  }

  /** Annuaire public : clubs actifs. `city` matche ville, région OU nom de département ; `dept` filtre par codes département ; `lat`/`lng` trient par distance. */
  async listClubs(filters: { sport?: string; city?: string; q?: string; region?: string; lat?: number; lng?: number; dept?: string[] }) {
    const where: Prisma.ClubWhereInput = { status: 'ACTIVE', sitePublished: true, listedInDirectory: true, ...LEGAL_SOCLE_WHERE };
    if (filters.q)    where.name = { contains: filters.q, mode: 'insensitive' };
    if (filters.city) where.OR = [
      { city:       { contains: filters.city, mode: 'insensitive' } },
      { region:     { contains: filters.city, mode: 'insensitive' } },
      { department: { contains: filters.city, mode: 'insensitive' } },
    ];
    if (filters.region) where.region = { equals: filters.region, mode: 'insensitive' };
    if (filters.sport)  where.clubSports = { some: { sport: { key: filters.sport } } };
    if (filters.dept?.length) where.departmentCode = { in: filters.dept };

    const clubs = await prisma.club.findMany({
      where,
      orderBy: { name: 'asc' },
      select: {
        id: true, slug: true, name: true, city: true, region: true, latitude: true, longitude: true,
        description: true, accentColor: true, logoUrl: true, coverImageUrl: true, tagline: true,
        clubSports: { select: { sport: { select: { key: true, name: true, icon: true } } } },
        // Ressources actives seulement — même définition que la vitrine (getClubBySlug),
        // sinon un terrain désactivé gonfle le compte de l'annuaire par rapport au club-house.
        _count: { select: { resources: { where: { isActive: true } } } },
      },
    });

    let mapped = clubs.map((c) => ({
      id: c.id, slug: c.slug, name: c.name, city: c.city, region: c.region,
      latitude: c.latitude, longitude: c.longitude,
      description: c.description, tagline: c.tagline,
      accentColor: c.accentColor, logoUrl: c.logoUrl, coverImageUrl: c.coverImageUrl,
      sports: c.clubSports.map((cs) => cs.sport),
      resourceCount: c._count.resources,
    }));

    // Tri par distance (clubs sans coordonnées repoussés en fin de liste).
    if (typeof filters.lat === 'number' && typeof filters.lng === 'number') {
      const origin = { lat: filters.lat, lng: filters.lng };
      mapped = mapped
        .map((c) => ({ c, d: c.latitude != null && c.longitude != null ? haversineKm(origin, { lat: c.latitude, lng: c.longitude }) : Infinity }))
        .sort((a, b) => a.d - b.d)
        .map((x) => x.c);
    }
    return mapped;
  }

  /** Résout un libellé de sous-domaine (slug actuel → moved:false ; alias historique → slug
   *  actuel + moved:true) ET répond au verrou de publication.
   *
   *  Cette route est appelée par le layout serveur du frontend à CHAQUE rendu de page d'un
   *  hôte club, pour la résolution d'alias. Y greffer le verrou évite un second aller-retour
   *  et garde la décision côté serveur — donc pas de clignotement, et le HTML servi à un
   *  robot d'indexation est bien la page d'attente.
   *
   *  ⚠️ La question d'appartenance n'est posée QUE si le club n'est pas publié, et seulement
   *  pour un lecteur identifié. Sinon on paierait deux requêtes sur chaque page de chaque
   *  club à cause d'une minorité de clubs en préparation. */
  async resolveSlug(slug: string, viewerId?: string, demoVisit = false) {
    const SELECT = {
      id: true, slug: true, name: true, tagline: true, logoUrl: true,
      accentColor: true, backgroundTint: true, titleFont: true, sitePublished: true,
      closedReason: true, closedBadge: true, closedMessage: true,
    } as const;

    let club = await prisma.club.findUnique({ where: { slug }, select: SELECT });
    let moved = false;
    if (!club) {
      const alias = await prisma.clubSlugAlias.findUnique({
        where: { slug },
        select: { club: { select: SELECT } },
      });
      if (!alias) throw new Error('CLUB_NOT_FOUND');
      club = alias.club;
      moved = true;
    }

    // ⚠️ Le test du préfixe vient AVANT toute requête : un club ordinaire — la quasi-totalité —
    // ne paie pas une lecture de plus sur une route appelée à chaque rendu de page.
    let demo: DemoBannerInfo | null = null;
    if (isDemoSlug(club.slug)) {
      const row = await prisma.demoClub.findUnique({
        where: { clubId: club.id },
        select: { playerEmail: true },
      });
      // `demoPasswordsFromEnv` lève quand `DEMO_PASSWORD` manque : ce n'est pas la faute de
      // cette route, et un club de démonstration doit rester résolvable.
      let playerPassword: string | undefined;
      try { playerPassword = demoPasswordsFromEnv().playerPassword; } catch { playerPassword = undefined; }
      // Une lecture de plus, seulement sur une démo ET pour un lecteur connecté.
      const viewer = row && viewerId
        ? await prisma.user.findUnique({ where: { id: viewerId }, select: { email: true } })
        : null;
      demo = demoBannerFor(club.slug, row, playerPassword, viewer?.email, demoVisit);
    }

    const base = { slug: club.slug, moved, published: club.sitePublished, demo };
    if (club.sitePublished) return { ...base, insider: false, brand: null };

    const insider = viewerId ? await this.isClubStaff(club.id, viewerId) : false;
    return {
      ...base,
      insider,
      // La marque voyage avec la réponse : la page « ouverture prochaine » se rend côté
      // serveur, sans dépendre de ClubProvider (qui fetch côté client, donc clignoterait).
      brand: {
        name: club.name, tagline: club.tagline, logoUrl: club.logoUrl,
        accentColor: club.accentColor, backgroundTint: club.backgroundTint,
        titleFont: club.titleFont,
        // Ce qu'annonce la page fermée. Vides = les textes du motif, résolus côté client par
        // `closedTexts` (`lib/access/closedSite.ts`) — un seul point de passage pour la page ET le
        // bandeau du staff.
        closedReason: club.closedReason, closedBadge: club.closedBadge, closedMessage: club.closedMessage,
      },
    };
  }

  /** Le lecteur fait-il partie de l'ÉQUIPE du club (`ClubMember`, tout rôle) ?
   *
   *  ⚠️ `ClubMember` et JAMAIS `ClubMembership` : un adhérent n'entre pas sur un site fermé.
   *  C'est l'objet même du lot du 2026-08-23 — un club en travaux ferme d'abord à ses membres,
   *  qui sont exactement ceux qui viendraient réserver.
   *  ⚠️ C'est bien CETTE table-là qu'il faut lire, et pas l'autre : le gérant qui vient de créer
   *  son club a une ligne `ClubMember` (rôle OWNER) et PAS de `ClubMembership`. Lire la seconde
   *  l'enfermerait dehors de son propre site, à la seconde exacte où il en a besoin.
   *  ⚠️ Les FACETTES (coach, juge-arbitre, organisateur) vivent sur `ClubMembership` : elles ne
   *  font donc pas entrer. Assumé — leurs surfaces de travail sont sous `/me/*`, hors de ce
   *  verrou, qui ne s'applique qu'aux chemins publics (`lib/access/siteGate.ts`). */
  private async isClubStaff(clubId: string, userId: string): Promise<boolean> {
    const staff = await prisma.clubMember.findUnique({
      where: { userId_clubId: { userId, clubId } }, select: { id: true },
    });
    return staff != null;
  }

  /** Détail public d'un club : sports activés + ressources actives. */
  async getClubBySlug(slug: string) {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: {
        id: true, slug: true, name: true, address: true, city: true, country: true,
        description: true, timezone: true, logoUrl: true, logoWideUrl: true, logoWideDarkUrl: true, coverImageUrl: true, accentColor: true, defaultThemeMode: true, status: true,
        backgroundTint: true, titleFont: true, tagline: true,
        sitePublished: true,
        showPlatformLinks: true, warnOtherClubBookings: true,
        publicBookingDays: true, memberBookingDays: true,
        bookingReleaseMode: true, publicReleaseHour: true, memberReleaseHour: true,
        showOtherClubsReservations: true,
        requireOnlinePayment: true,
        requireCardFingerprint: true,
        stripeAccountStatus: true,
        levelSystemEnabled: true,
        // Horaires : servent à borner la grille des feuilles d'alerte (cf. `alertHours` plus bas).
        weeklyHours: true,
        // Sert au filtre Creuses/Pleines de /parties (clubHasOffPeakHours) — additif, absent
        // avant le 2026-09-01.
        offPeakHours: true,
        cancellationCutoffHours: true,
        refundOnCancelWithinCutoff: true,
        matchLeaveRefund: true,
        clubHouseSections: true,
        clubHouseKioskSeconds: true,
        clubSports: {
          select: {
            id: true, slotStepMin: true, durationsMin: true,
            sport: { select: { id: true, key: true, name: true, resourceNoun: true, defaultSlotStepMin: true, defaultDurationsMin: true, icon: true, surfaces: true, hasLighting: true, soldWhole: true } },
            resources: {
              where: { isActive: true },
              orderBy: { name: 'asc' },
              // openHour/closeHour : repli seulement (cf. resolveWeeklyHours), gardés pour lui.
              select: { id: true, name: true, attributes: true, price: true, openHour: true, closeHour: true, weeklyHours: true },
            },
          },
        },
        showOffersPublicly: true,
        ...LEGAL_SOCLE_SELECT,
      },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    for (const cs of club.clubSports) cs.resources.sort(bySortOrder); // ordre manuel
    const legalReady = clubLegalComplete(club);
    // Destructuration explicite : les 6 champs du socle légal (miroir de LEGAL_SOCLE_FIELDS
    // dans legalSocle.ts) ne sortent JAMAIS du payload public — seuls les booléens dérivés
    // legalReady/onlinePaymentEnabled en sortent. (mediatorName n'est plus dans ce select du
    // tout — facultatif, non bloquant — donc rien à en exclure ici.)
    const { legalEntityName, legalForm, siret, legalRepresentative, legalEmail, legalPhone, showOffersPublicly, ...publicClub } = club;
    // « Nos offres » a-t-elle quelque chose à montrer ? Un texte publié, ou une vitrine ouverte
    // avec au moins une formule. Le pied de page retire son lien sinon : il menait à une page vide.
    const [offersText, plans, packages] = await Promise.all([
      prisma.clubPage.count({ where: { clubId: club.id, kind: 'OFFRES', published: true } }),
      showOffersPublicly ? prisma.subscriptionPlan.count({ where: { clubId: club.id, isActive: true } }) : 0,
      showOffersPublicly ? prisma.packageTemplate.count({ where: { clubId: club.id, isActive: true } }) : 0,
    ]);
    const hasOffersPage = offersText + plans + packages > 0;
    // Bornes de la grille des feuilles d'alerte, dérivées des semaines EFFECTIVES de tous les
    // terrains actifs (override de terrain, puis repli sur les heures entières historiques).
    // ⚠️ Le client ne peut PAS les calculer : il ne voit ni les horaires propres à un terrain
    // détaché ni ce repli. Figée à 8h–23h, la grille rendait muette toute alerte visant un
    // créneau hors de cette plage — cf. `alertHourBounds`.
    const clubWeekly = club.weeklyHours as WeeklyHours | null;
    const alertHours = alertHourBounds(
      club.clubSports.flatMap((cs) => cs.resources.map(
        (r) => resolveWeeklyHours(clubWeekly, r.weeklyHours as WeeklyHours | null, r),
      )),
    );
    return {
      ...publicClub,
      cashUi: cashUiFlags(club.id),
      accessControl: accessControlEnabled(),
      alertHours,
      hasOffersPage,
      legalReady,
      onlinePaymentEnabled: club.stripeAccountStatus === 'ACTIVE' && legalReady,
    };
  }

  /** Détail d'un club pour le back-office (préremplissage des réglages). */
  async getClubForAdmin(clubId: string) {
    return prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: {
        id: true, slug: true, name: true, description: true, address: true, city: true, country: true,
        timezone: true, logoUrl: true, logoWideUrl: true, logoWideDarkUrl: true, coverImageUrl: true, accentColor: true, defaultThemeMode: true, status: true,
        backgroundTint: true, titleFont: true, tagline: true,
        closedReason: true, closedBadge: true, closedMessage: true,
        sitePublished: true, listedInDirectory: true, listTournamentsNationally: true, listOpenMatchesNationally: true, showOffersPublicly: true, publicBookingDays: true, memberBookingDays: true, offPeakHours: true,
        showPlatformLinks: true, warnOtherClubBookings: true,
        bookingReleaseMode: true, publicReleaseHour: true, memberReleaseHour: true,
        bookingQuotas: true,
        playerChangeCutoffHours: true, cancellationCutoffHours: true,
        showOtherClubsReservations: true,
        refundOnCancelWithinCutoff: true,
        matchLeaveRefund: true,
        levelSystemEnabled: true,
        stripeAccountId: true,
        stripeAccountStatus: true,
        requireOnlinePayment: true,
        requireCardFingerprint: true,
        quickPaymentMethods: true,
        customPaymentMethods: true,
        payAtClubOnly: true,
        preRegistrationEmail: true,
        // Lu par Réglages › Encaissement pour DIRE à quelle adresse partira l'email de pré-inscription.
        contactEmail: true,
        vatEnabled: true,
        clubHouseSections: true,
        clubHouseKioskSeconds: true,
        legalEntityName: true, legalForm: true, siret: true, vatNumber: true,
        legalRepresentative: true, legalEmail: true, legalPhone: true,
        mediatorName: true, mediatorUrl: true,
        // Raison sociale renvoyée par l'API d'État à la création (`createClub`). Sert à
        // PRÉ-REMPLIR le socle légal dans le wizard : sans elle, l'étape redemanderait une
        // information que Palova possède déjà. Lecture seule — `legalEntityName` fait foi.
        siretLegalName: true,
      },
    });
  }

  /** Met à jour profil/branding/fenêtres d'un club (déjà scopé par requireClubMember). */
  async updateClub(clubId: string, params: {
    name?: string; description?: string; address?: string; city?: string;
    timezone?: string; logoUrl?: string; logoWideUrl?: string | null; logoWideDarkUrl?: string | null; coverImageUrl?: string | null; accentColor?: string; defaultThemeMode?: string;
    backgroundTint?: string; titleFont?: string; tagline?: string | null;
    sitePublished?: boolean; closedReason?: string; closedBadge?: string | null; closedMessage?: string | null;
    listedInDirectory?: boolean; listTournamentsNationally?: boolean; listOpenMatchesNationally?: boolean; showOffersPublicly?: boolean; publicBookingDays?: number; memberBookingDays?: number;
    showPlatformLinks?: boolean; warnOtherClubBookings?: boolean;
    bookingReleaseMode?: 'DAY_AT_HOUR' | 'ROLLING_SLOT' | 'WINDOW_SHIFT';
    publicReleaseHour?: number;
    memberReleaseHour?: number;
    offPeakHours?: OffPeakHours | null;
    weeklyHours?: unknown;
    bookingQuotas?: unknown;
    playerChangeCutoffHours?: number;
    cancellationCutoffHours?: number;
    showOtherClubsReservations?: boolean;
    refundOnCancelWithinCutoff?: boolean;
    matchLeaveRefund?: 'ALWAYS' | 'WITHIN_CUTOFF';
    levelSystemEnabled?: boolean;
    requireOnlinePayment?: boolean;
    requireCardFingerprint?: boolean;
    quickPaymentMethods?: string[];
    customPaymentMethods?: string[];
    payAtClubOnly?: boolean;
    preRegistrationEmail?: boolean;
    vatEnabled?: boolean;
    clubHouseSections?: unknown;
    clubHouseKioskSeconds?: number;
    legalEntityName?: string;
    legalForm?: string;
    siret?: string;
    vatNumber?: string;
    legalRepresentative?: string;
    legalEmail?: string;
    legalPhone?: string;
    mediatorName?: string;
    mediatorUrl?: string;
  }) {
    // Re-géocode uniquement si l'adresse ou la ville change (BAN gratuit mais on évite le bruit).
    let geoData: Record<string, unknown> = {};
    if (params.address !== undefined || params.city !== undefined) {
      const current = await prisma.club.findUnique({ where: { id: clubId }, select: { address: true, city: true } });
      const newAddress = params.address !== undefined ? params.address : current?.address ?? '';
      const newCity = params.city !== undefined ? params.city : current?.city ?? null;
      const changed = (newAddress ?? '') !== (current?.address ?? '') || (newCity ?? '') !== (current?.city ?? '');
      if (changed) {
        const geo = await geocodeAddress({ address: newAddress, city: newCity });
        geoData = geo
          ? { latitude: geo.latitude, longitude: geo.longitude, region: geo.region, department: geo.department, departmentCode: geo.departmentCode, postalCode: geo.postalCode }
          : { latitude: null, longitude: null, region: null, department: null, departmentCode: null, postalCode: null };
      }
    }

    const clamp = (n: number) => Math.max(0, Math.min(365, Math.trunc(n)));
    const clampHour = (n: number) => Math.max(0, Math.min(23, Math.trunc(n)));
    const VALID_RELEASE_MODES = new Set(['DAY_AT_HOUR', 'ROLLING_SLOT', 'WINDOW_SHIFT']);
    const VALID_MATCH_LEAVE_REFUND = new Set(['ALWAYS', 'WITHIN_CUTOFF']);
    // Champ d'identité légale : on trim, et une chaîne vide efface le champ (null).
    const legal = (v: string | undefined) => (v === undefined ? undefined : (v.trim() || null));
    // Validé AVANT l'écriture : une semaine malformée doit lever, pas s'enregistrer à moitié.
    const weeklyHours = params.weeklyHours !== undefined
      ? validateWeeklyHoursInput(params.weeklyHours)
      : undefined;

    const updated = await prisma.club.update({
      where: { id: clubId },
      data: {
        ...geoData,
        ...(params.offPeakHours !== undefined ? { offPeakHours: normalizeOffPeakHours(params.offPeakHours) } : {}),
        ...(weeklyHours !== undefined
          ? { weeklyHours: (weeklyHours ?? Prisma.DbNull) as Prisma.InputJsonValue } : {}),
        ...(params.bookingQuotas !== undefined ? { bookingQuotas: normalizeBookingQuotas(params.bookingQuotas) } : {}),
        ...(params.name !== undefined ? { name: params.name.trim() } : {}),
        ...(params.description !== undefined ? { description: params.description } : {}),
        ...(params.address !== undefined ? { address: params.address } : {}),
        ...(params.city !== undefined ? { city: params.city } : {}),
        ...(params.timezone !== undefined ? { timezone: params.timezone } : {}),
        ...(params.logoUrl !== undefined ? { logoUrl: params.logoUrl } : {}),
        ...(params.logoWideUrl !== undefined ? { logoWideUrl: params.logoWideUrl } : {}),
        ...(params.logoWideDarkUrl !== undefined ? { logoWideDarkUrl: params.logoWideDarkUrl } : {}),
        ...(params.coverImageUrl !== undefined ? { coverImageUrl: params.coverImageUrl || null } : {}),
        ...(params.accentColor !== undefined ? { accentColor: params.accentColor } : {}),
        ...(params.defaultThemeMode !== undefined ? { defaultThemeMode: params.defaultThemeMode } : {}),
        ...(params.backgroundTint !== undefined && (CLUB_BACKGROUND_TINTS as readonly string[]).includes(params.backgroundTint)
          ? { backgroundTint: params.backgroundTint } : {}),
        ...(params.titleFont !== undefined && (CLUB_TITLE_FONTS as readonly string[]).includes(params.titleFont)
          ? { titleFont: params.titleFont } : {}),
        ...(params.tagline !== undefined
          ? { tagline: (params.tagline ?? '').trim().slice(0, CLUB_TAGLINE_MAX) || null } : {}),
        ...(typeof params.sitePublished === 'boolean' ? { sitePublished: params.sitePublished } : {}),
        ...(params.closedReason !== undefined && (CLUB_CLOSED_REASONS as readonly string[]).includes(params.closedReason)
          ? { closedReason: params.closedReason } : {}),
        ...(params.closedBadge !== undefined
          ? { closedBadge: (params.closedBadge ?? '').trim().slice(0, CLUB_CLOSED_BADGE_MAX) || null } : {}),
        ...(params.closedMessage !== undefined
          ? { closedMessage: (params.closedMessage ?? '').trim().slice(0, CLUB_CLOSED_MESSAGE_MAX) || null } : {}),
        ...(typeof params.listedInDirectory === 'boolean' ? { listedInDirectory: params.listedInDirectory } : {}),
        ...(typeof params.showPlatformLinks === 'boolean' ? { showPlatformLinks: params.showPlatformLinks } : {}),
        ...(typeof params.warnOtherClubBookings === 'boolean' ? { warnOtherClubBookings: params.warnOtherClubBookings } : {}),
        ...(typeof params.listTournamentsNationally === 'boolean' ? { listTournamentsNationally: params.listTournamentsNationally } : {}),
        ...(typeof params.listOpenMatchesNationally === 'boolean' ? { listOpenMatchesNationally: params.listOpenMatchesNationally } : {}),
        ...(typeof params.showOffersPublicly === 'boolean' ? { showOffersPublicly: params.showOffersPublicly } : {}),
        ...(typeof params.publicBookingDays === 'number' ? { publicBookingDays: clamp(params.publicBookingDays) } : {}),
        ...(typeof params.memberBookingDays === 'number' ? { memberBookingDays: clamp(params.memberBookingDays) } : {}),
        ...(params.bookingReleaseMode !== undefined && VALID_RELEASE_MODES.has(params.bookingReleaseMode) ? { bookingReleaseMode: params.bookingReleaseMode } : {}),
        ...(typeof params.publicReleaseHour === 'number' ? { publicReleaseHour: clampHour(params.publicReleaseHour) } : {}),
        ...(typeof params.memberReleaseHour === 'number' ? { memberReleaseHour: clampHour(params.memberReleaseHour) } : {}),
        ...(typeof params.playerChangeCutoffHours === 'number' ? { playerChangeCutoffHours: clamp(params.playerChangeCutoffHours) } : {}),
        ...(typeof params.cancellationCutoffHours === 'number' ? { cancellationCutoffHours: clamp(params.cancellationCutoffHours) } : {}),
        ...(typeof params.showOtherClubsReservations === 'boolean' ? { showOtherClubsReservations: params.showOtherClubsReservations } : {}),
        ...(typeof params.refundOnCancelWithinCutoff === 'boolean' ? { refundOnCancelWithinCutoff: params.refundOnCancelWithinCutoff } : {}),
        ...(params.matchLeaveRefund !== undefined && VALID_MATCH_LEAVE_REFUND.has(params.matchLeaveRefund) ? { matchLeaveRefund: params.matchLeaveRefund } : {}),
        ...(typeof params.levelSystemEnabled === 'boolean' ? { levelSystemEnabled: params.levelSystemEnabled } : {}),
        ...(typeof params.requireOnlinePayment === 'boolean' ? { requireOnlinePayment: params.requireOnlinePayment } : {}),
        ...(typeof params.requireCardFingerprint === 'boolean' ? { requireCardFingerprint: params.requireCardFingerprint } : {}),
        ...(Array.isArray(params.quickPaymentMethods) ? { quickPaymentMethods: normalizeQuickPaymentMethods(params.quickPaymentMethods) } : {}),
        ...(Array.isArray(params.customPaymentMethods) ? { customPaymentMethods: normalizeCustomPaymentMethods(params.customPaymentMethods) } : {}),
        ...(typeof params.payAtClubOnly === 'boolean' ? { payAtClubOnly: params.payAtClubOnly } : {}),
        ...(typeof params.preRegistrationEmail === 'boolean' ? { preRegistrationEmail: params.preRegistrationEmail } : {}),
        ...(typeof params.vatEnabled === 'boolean' ? { vatEnabled: params.vatEnabled } : {}),
        ...(params.clubHouseSections !== undefined ? { clubHouseSections: normalizeClubHouseSections(params.clubHouseSections) } : {}),
        ...(typeof params.clubHouseKioskSeconds === 'number' ? { clubHouseKioskSeconds: normalizeKioskSeconds(params.clubHouseKioskSeconds) } : {}),
        ...(params.legalEntityName !== undefined ? { legalEntityName: legal(params.legalEntityName) } : {}),
        ...(params.legalForm !== undefined ? { legalForm: legal(params.legalForm) } : {}),
        ...(params.siret !== undefined ? { siret: legal(params.siret) } : {}),
        ...(params.vatNumber !== undefined ? { vatNumber: legal(params.vatNumber) } : {}),
        ...(params.legalRepresentative !== undefined ? { legalRepresentative: legal(params.legalRepresentative) } : {}),
        ...(params.legalEmail !== undefined ? { legalEmail: legal(params.legalEmail) } : {}),
        ...(params.legalPhone !== undefined ? { legalPhone: legal(params.legalPhone) } : {}),
        ...(params.mediatorName !== undefined ? { mediatorName: legal(params.mediatorName) } : {}),
        ...(params.mediatorUrl !== undefined ? { mediatorUrl: legal(params.mediatorUrl) } : {}),
      },
    });

    // ⚠️ Un changement d'horaires change la grille : sans cette purge, la page Réserver sert
    // l'ancienne pendant tout le TTL du micro-cache. Ciblé sur les horaires seuls — jeter le
    // cache à chaque renommage de club ruinerait le bénéfice du rush de minuit.
    if (weeklyHours !== undefined) invalidateClubAvailability(clubId);

    return updated;
  }

  // --- Membres (fichier-membres du club ; être membre non bloqué = pouvoir réserver) ---

  async listMembers(clubId: string) {
    const now = new Date();
    // Comptes supprimés (RGPD) exclus : leurs lignes anonymisées sont inertes et pollueraient KPI/CSV.
    // Le compte super-admin plateforme est invisible côté club (son adhésion éventuelle est technique).
    const [members, staff, subs, packages] = await Promise.all([
      prisma.clubMembership.findMany({
        where: { clubId, user: { deletedAt: null, isSuperAdmin: false } },
        orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        select: {
          id: true, isSubscriber: true, membershipNo: true, status: true, note: true, watch: true, isReferee: true, createdAt: true,
          user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatarUrl: true } },
        },
      }),
      // rôle back-office (table ClubMember) mappé par userId — une requête pour tout le club
      prisma.clubMember.findMany({ where: { clubId }, select: { userId: true, role: true } }),
      // abonnements club actifs (prédicat miroir de subscription.service.listMySubscriptionsBySlug)
      // select élargi : la ligne membre porte le cycle de vie (échéance/prix/sport/id) en contexte abonnés.
      prisma.subscription.findMany({
        where: { clubId, ...coveringWhere(now) },
        select: { id: true, userId: true, planId: true, expiresAt: true, cancelAt: true, periodPriceSnapshot: true, periodMonths: true, status: true, sportKeys: true, plan: { select: { name: true } } },
      }),
      // carnets / porte-monnaie — utilisabilité calculée en JS (isUsable, miroir de memberStats.service)
      prisma.memberPackage.findMany({
        where: { clubId },
        select: { userId: true, creditsRemaining: true, amountRemaining: true, expiresAt: true },
      }),
    ]);
    const roleByUser = new Map(staff.map((s) => [s.userId, s.role]));
    const userIds = members.map((m) => m.user.id);

    // Statut coach (table coaches, userId lié) — une requête pour tout le club, pas de N+1.
    const coachRows = userIds.length === 0
      ? []
      : await prisma.coach.findMany({ where: { clubId, isActive: true, userId: { in: userIds } }, select: { userId: true } });
    const coachUserIds = new Set(coachRows.map((c) => c.userId));

    const [levels, lastSeenRows] = await Promise.all([
      // niveau padel (clé fixe — jamais de sport préféré par user = N+1) ; tolère l'absence de sport
      this.ratingService.getLevelsForUsers(userIds, LEVEL_SPORT_KEY).catch(() => ({} as Record<string, UserLevel>)),
      // dernière réservation CONFIRMED passée (organisateur OU participant), en une requête pour tout le club
      userIds.length === 0
        ? Promise.resolve([] as { userId: string; lastSeenAt: Date }[])
        : prisma.$queryRaw<{ userId: string; lastSeenAt: Date }[]>(Prisma.sql`
            SELECT t."user_id" AS "userId", MAX(t."start_time") AS "lastSeenAt"
            FROM (
              SELECT r."user_id", r."start_time"
              FROM "reservations" r
              JOIN "resources" rs ON rs."id" = r."resource_id"
              WHERE rs."club_id" = ${clubId} AND r."status" = 'CONFIRMED'
                AND r."start_time" <= ${now} AND r."user_id" IS NOT NULL
              UNION ALL
              SELECT rp."user_id", r."start_time"
              FROM "reservation_participants" rp
              JOIN "reservations" r ON r."id" = rp."reservation_id"
              JOIN "resources" rs ON rs."id" = r."resource_id"
              WHERE rs."club_id" = ${clubId} AND r."status" = 'CONFIRMED'
                AND r."start_time" <= ${now}
            ) t
            GROUP BY t."user_id"
          `),
    ]);

    // Tous les abonnements du membre contribuent, une seule fois, au total normalisé.
    const revenueByUser = new Map<string, number>();
    for (const s of subs) if (countsInRecurringRevenue(s, now)) {
      revenueByUser.set(s.userId, (revenueByUser.get(s.userId) ?? 0) + monthlyCentsOf(s));
    }
    type MemberSub = { id: string; planId: string; planName: string; expiresAt: string; periodPriceSnapshot: string; periodMonths: number; monthlyRevenueCents: number; sportKeys: string[] };
    const subByUser = new Map<string, MemberSub>();
    for (const s of subs) if (!subByUser.has(s.userId)) subByUser.set(s.userId, {
      id: s.id, planId: s.planId, planName: s.plan?.name ?? '',
      expiresAt: s.expiresAt.toISOString(), periodPriceSnapshot: s.periodPriceSnapshot.toString(), sportKeys: s.sportKeys,
      periodMonths: s.periodMonths, monthlyRevenueCents: revenueByUser.get(s.userId) ?? 0,
    });

    const num = (v: unknown) => (v == null ? 0 : Number(v));
    const isUsable = (p: { creditsRemaining: number | null; amountRemaining: unknown; expiresAt: Date | null }) =>
      (p.expiresAt == null || p.expiresAt.getTime() > now.getTime())
      && ((p.creditsRemaining ?? 0) > 0 || num(p.amountRemaining) > 0);
    const usableByUser = new Set<string>();
    for (const p of packages) if (isUsable(p)) usableByUser.add(p.userId);

    const lastSeenBy = new Map(lastSeenRows.map((r) => [r.userId, r.lastSeenAt]));

    return members.map((m) => ({
      id: m.id, userId: m.user.id,
      firstName: m.user.firstName, lastName: m.user.lastName, email: m.user.email, phone: m.user.phone,
      avatarUrl: m.user.avatarUrl ?? null,
      isSubscriber: m.isSubscriber, membershipNo: m.membershipNo, status: m.status, note: m.note, watch: m.watch, since: m.createdAt,
      staffRole: roleByUser.get(m.user.id) ?? null,
      level: levels[m.user.id] ?? null,
      hasActiveSubscription: subByUser.has(m.user.id),
      subscriptionPlan: subByUser.get(m.user.id)?.planName ?? null,
      subscription: subByUser.get(m.user.id) ?? null,
      hasActivePackage: usableByUser.has(m.user.id),
      lastSeenAt: lastSeenBy.get(m.user.id)?.toISOString() ?? null,
      isCoach: coachUserIds.has(m.user.id),
      isReferee: m.isReferee,
    }));
  }

  /** Drapeau « à surveiller » d'un membre (clé userId+clubId, depuis la fiche). */
  async setMemberWatch(clubId: string, userId: string, watch: boolean) {
    const res = await prisma.clubMembership.updateMany({ where: { clubId, userId }, data: { watch } });
    if (res.count === 0) throw new Error('MEMBER_NOT_FOUND');
    return { userId, watch };
  }

  /**
   * Facette « juge-arbitre » d'un membre (colonne ClubMembership.isReferee). Idempotent.
   * Pas de garde self/owner — être J/A ne confère aucun privilège sur le club, seulement sur
   * les tournois qu'on lui assigne (miroir de CoachService.setMemberCoach).
   * Lève : MEMBER_NOT_FOUND si la cible n'est pas membre du club.
   */
  async setMemberReferee(clubId: string, userId: string, isReferee: boolean) {
    const res = await prisma.clubMembership.updateMany({ where: { clubId, userId }, data: { isReferee } });
    if (res.count === 0) throw new Error('MEMBER_NOT_FOUND');
    return { userId, isReferee };
  }

  /**
   * Vivier des J/A du club (membres ACTIVE portant la facette) — alimente le picker du tournoi.
   * Le prédicat ACTIVE + facette est le miroir de TournamentService.resolveReferee (le gate de
   * l'espace arbitrage) : on ne propose jamais un J/A que la garde refuserait ensuite.
   * Comptes supprimés / super-admin exclus, comme listMembers (leurs lignes sont inertes ou techniques).
   */
  async listReferees(clubId: string) {
    const rows = await prisma.clubMembership.findMany({
      where: { clubId, isReferee: true, status: 'ACTIVE', user: { deletedAt: null, isSuperAdmin: false } },
      orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
      select: { refereeTournamentDefaults: true, user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
    });
    // Le format de score et le groupe de discussion par défaut du J/A voyagent avec lui : le
    // formulaire de création les PRÉ-REMPLIT quand on le choisit, sous les yeux de l'admin.
    return rows.map((r) => {
      const d = normalizeRefereeDefaults(r.refereeTournamentDefaults);
      return {
        userId: r.user.id, firstName: r.user.firstName, lastName: r.user.lastName, avatarUrl: r.user.avatarUrl ?? null,
        defaults: { scoreFormat: d.scoreFormat ?? null, groupChat: d.groupChat ?? null },
      };
    });
  }

  /**
   * Facette « organisateur d'events » d'un membre (colonne ClubMembership.isOrganizer). Idempotent.
   * Strict miroir de setMemberReferee : pas de garde self/owner — être organisateur ne confère
   * aucun privilège sur le club, seulement sur les events qu'on lui assigne.
   * Lève : MEMBER_NOT_FOUND si la cible n'est pas membre du club.
   */
  async setMemberOrganizer(clubId: string, userId: string, isOrganizer: boolean) {
    const res = await prisma.clubMembership.updateMany({ where: { clubId, userId }, data: { isOrganizer } });
    if (res.count === 0) throw new Error('MEMBER_NOT_FOUND');
    return { userId, isOrganizer };
  }

  /**
   * Vivier des organisateurs du club (membres ACTIVE portant la facette) — alimente le picker
   * de /admin/events. Le prédicat est le miroir de EventService.resolveOrganizer : on ne propose
   * jamais quelqu'un que la garde de désignation refuserait ensuite.
   */
  async listOrganizers(clubId: string) {
    const rows = await prisma.clubMembership.findMany({
      where: { clubId, isOrganizer: true, status: 'ACTIVE', user: { deletedAt: null, isSuperAdmin: false } },
      orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
      select: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
    });
    return rows.map((r) => ({
      userId: r.user.id, firstName: r.user.firstName, lastName: r.user.lastName, avatarUrl: r.user.avatarUrl ?? null,
    }));
  }

  /**
   * Rôle back-office d'un membre (table ClubMember). Attribuable : ADMIN | STAFF ;
   * null = révocation (idempotente). Le OWNER est intouchable, et on ne se modifie
   * jamais soi-même (évite de se retirer l'accès par accident).
   */
  async setMemberStaffRole(clubId: string, actorUserId: string, targetUserId: string, role: 'ADMIN' | 'STAFF' | null) {
    if (role !== null && role !== 'ADMIN' && role !== 'STAFF') throw new Error('VALIDATION_ERROR');
    if (targetUserId === actorUserId) throw new Error('CANNOT_CHANGE_SELF');
    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: targetUserId, clubId } }, select: { id: true },
    });
    if (!membership) throw new Error('MEMBER_NOT_FOUND');
    const current = await prisma.clubMember.findUnique({
      where: { userId_clubId: { userId: targetUserId, clubId } }, select: { role: true },
    });
    if (current?.role === 'OWNER') throw new Error('CANNOT_CHANGE_OWNER');
    if (role === null) {
      // `not: 'OWNER'` = défense en profondeur derrière la garde ci-dessus
      await prisma.clubMember.deleteMany({ where: { userId: targetUserId, clubId, role: { not: 'OWNER' } } });
    } else {
      // Lu-puis-écrit sans transaction : rien ne promeut en OWNER à l'exécution (créé uniquement à la création du club).
      await prisma.clubMember.upsert({
        where: { userId_clubId: { userId: targetUserId, clubId } },
        update: { role },
        create: { userId: targetUserId, clubId, role },
      });
    }
    return { userId: targetUserId, staffRole: role };
  }

  /** Adhésion idempotente d'un user à un club (ACTIVE si absente ; garde le statut existant, BLOCKED inclus). */
  async ensureMembership(userId: string, clubId: string) {
    const existing = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } } });
    if (existing) return existing;
    return prisma.clubMembership.create({ data: { userId, clubId } });
  }

  /** Ajoute un membre par email (le compte joueur doit déjà exister). */
  async addMemberByEmail(clubId: string, email: string) {
    const user = await prisma.user.findFirst({ where: { email: { equals: (email || '').trim(), mode: 'insensitive' } } });
    // Le compte super-admin plateforme n'est pas rattachable à un club : traité comme inexistant (pas d'énumération).
    if (!user || user.isSuperAdmin) throw new Error('USER_NOT_FOUND');
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: user.id, clubId } },
      update: { status: 'ACTIVE' },
      create: { userId: user.id, clubId },
    });
    return { ok: true };
  }

  /**
   * Crée un membre directement (compte + adhésion). Pas d'emailing : renvoie un
   * mot de passe temporaire à transmettre au joueur (durcir plus tard via invitation).
   */
  /**
   * Forme « ligne membre » (miroir non enrichi de `listMembers`) pour un membre créé/rattaché
   * à la volée : évite au front un `adminGetMembers` complet juste pour retrouver la ligne
   * qu'il vient de créer. Les champs d'enrichissement (niveau, abonnement…) sont neutres/vides
   * pour un membre tout juste créé — cohérent, pas d'aller-retour supplémentaire pour les calculer.
   */
  private toMemberRow(membership: { id: string; isSubscriber: boolean; membershipNo: string | null; status: string; note: string | null; watch: boolean; createdAt: Date },
    user: { id: string; firstName: string; lastName: string; email: string; phone: string | null; avatarUrl: string | null }) {
    return {
      id: membership.id, userId: user.id,
      firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phone,
      avatarUrl: user.avatarUrl ?? null,
      isSubscriber: membership.isSubscriber, membershipNo: membership.membershipNo,
      status: membership.status, note: membership.note, watch: membership.watch, since: membership.createdAt,
      staffRole: null, level: null, hasActiveSubscription: false, subscriptionPlan: null, subscription: null,
      hasActivePackage: false, lastSeenAt: null, isCoach: false,
    };
  }

  async createMember(clubId: string, params: { firstName: string; lastName: string; email?: string | null; phone?: string; membershipNo?: string; birthDate?: string | null; sex?: 'MALE' | 'FEMALE' | null; allowNoContact?: boolean }) {
    const firstName = (params.firstName || '').trim();
    const lastName  = (params.lastName || '').trim();
    const phone     = params.phone?.trim() || null;
    if (!firstName || !lastName) throw new Error('VALIDATION_ERROR');
    // ⚠️ Le sexe est POSÉ À LA CRÉATION depuis le 2026-09-01 : sans lui, un joueur créé au
    // comptoir naît `sex: null` et se voit refuser l'entrée d'une partie Féminine ou Mixte
    // (`SEX_REQUIRED`, `matchTeams.ts`) — refus que rien à l'écran n'explique au caissier.
    // Même validation que `updateMembership`.
    if (params.sex != null && params.sex !== 'MALE' && params.sex !== 'FEMALE') throw new Error('VALIDATION_ERROR');
    const sex = params.sex ?? null;
    // ⚠️ DEUX cas distincts d'un joueur sans adresse, et ils COEXISTENT (décision d'Emil du
    // 2026-09-07, en fusionnant le guichet du planning avec l'import du fichier adhérents) —
    // `User.email` est NOT NULL UNIQUE, donc chacun reçoit une adresse de SYNTHÈSE, sur un
    // domaine bloqué EN DUR au transport (`email/mailer.ts`) : la garantie qu'aucun email ne
    // leur partira est de construction, jamais un réglage.
    //   • un TÉLÉPHONE et pas d'email ⇒ INVITÉ du comptoir (`utils/guests.ts`). Il compte dans
    //     la partie et à la caisse, sans compte à activer, et le club peut le rappeler.
    //   • ni l'un ni l'autre ⇒ LICENCIÉ IMPORTÉ (`email/noMail.ts`). Un fichier ADOC est plein
    //     de licenciés sans adresse — les enfants de l'école surtout.
    // ⚠️ Le TÉLÉPHONE est le seul discriminant, et le cas « ni email ni téléphone » est
    // REFUSÉ PAR DÉFAUT : au comptoir c'est une saisie incomplète, et on créerait un membre
    // que plus personne ne peut joindre. Seul l'IMPORT le réclame (`allowNoContact`), parce que
    // c'est la réalité d'un fichier ADOC — drapeau EXPLICITE, jamais déduit du contexte : un
    // service partagé ne peut pas deviner lequel de ses deux appelants l'appelle.
    // ⚠️ La SAISIE manuelle continue d'exiger l'adresse complète, elle : c'est la route qui la
    // vérifie (`POST /members/create`), pas ce service.
    const given = (params.email || '').trim();
    if (!given && !phone && !params.allowNoContact) throw new Error('VALIDATION_ERROR');
    const email = given
      || (phone ? guestEmail(randomUUID().replace(/-/g, '').slice(0, 12))
                : `membre-${randomUUID()}@${NO_MAIL_DOMAIN}`);
    const membershipNo = params.membershipNo?.trim() || null;
    const birthDate = params.birthDate ? new Date(`${params.birthDate}T00:00:00.000Z`) : null;

    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (existing) {
      // Le compte super-admin plateforme n'est jamais rattaché à un club (même code que le compte inconnu).
      if (existing.isSuperAdmin) throw new Error('USER_NOT_FOUND');
      const membership = await prisma.clubMembership.upsert({
        where: { userId_clubId: { userId: existing.id, clubId } },
        update: { status: 'ACTIVE', membershipNo },
        create: { userId: existing.id, clubId, membershipNo },
      });
      // ⚠️ On COMBLE un trou, on n'écrase JAMAIS : rattacher un compte ne doit pas réécrire
      // l'identité de son propriétaire (même règle que `owner.attachExisting`, qui n'écrit que
      // les CGV). Un club qui importe son fichier peut donc renseigner une date de naissance
      // absente, jamais corriger celle que le joueur a saisie lui-même.
      const fill: { birthDate?: Date; sex?: 'MALE' | 'FEMALE' } = {};
      if (birthDate && !existing.birthDate) fill.birthDate = birthDate;
      if (sex && !existing.sex) fill.sex = sex;
      if (Object.keys(fill).length) {
        await prisma.user.update({ where: { id: existing.id }, data: fill });
      }
      return { tempPassword: null as string | null, existed: true, userId: existing.id, member: this.toMemberRow(membership, existing) };
    }

    const tempPassword = Math.random().toString(36).slice(2, 10);
    const hashed = await bcrypt.hash(tempPassword, 10);
    const user = await prisma.user.create({
      data: { email, password: hashed, firstName, lastName, phone, birthDate, sex },
    });
    const membership = await prisma.clubMembership.create({ data: { userId: user.id, clubId, membershipNo } });
    return { tempPassword, existed: false, userId: user.id, member: this.toMemberRow(membership, user) };
  }

  /**
   * Import du fichier adhérents d'un club (export ADOC de la FFT, ou n'importe quel tableur).
   *
   * ⚠️ **Jamais transactionnel** : sur un fichier de 400 lignes, tout annuler à cause d'une
   * ligne fautive obligerait le club à corriger à l'aveugle et à recommencer. On écrit ce qui
   * passe et on RESTITUE le motif de chaque refus, avec le numéro de ligne du tableur.
   * ⚠️ **Séquentiel, jamais en parallèle** : `createMember` lit puis écrit sur l'adresse
   * (`findFirst` puis `create`). Deux lignes concurrentes portant la même adresse passeraient
   * toutes deux la lecture et la seconde échouerait sur la contrainte d'unicité — ou pire,
   * créerait deux comptes si la contrainte venait à sauter.
   * ⚠️ Le parsing du fichier vit côté client (`frontend/lib/admin/membersImport.ts`, pur et testable),
   * mais chaque ligne est REVALIDÉE ici : le client n'est qu'un aperçu.
   */
  async importMembers(
    clubId: string,
    rows: Array<{ firstName?: unknown; lastName?: unknown; email?: unknown; phone?: unknown; membershipNo?: unknown; birthDate?: unknown }>,
  ) {
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('VALIDATION_ERROR');
    // Garde-fou de volume : le plus gros club de France est à ~2 000 licenciés. Au-delà, c'est
    // un mauvais fichier, pas un gros club — et une requête qui tiendrait la connexion trop
    // longtemps. Le club scinde son fichier, ce qui reste possible (l'import est idempotent).
    if (rows.length > MEMBER_IMPORT_MAX_ROWS) throw new Error('IMPORT_TOO_LARGE');

    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    let created = 0;
    let attached = 0;
    const rejected: Array<{ line: number; name: string; reason: string }> = [];

    // Sans adresse, `createMember` ne peut rien reconnaître : réimporter le même fichier
    // recréait chaque licencié sans email. On les retrouve parmi les membres déjà sans adresse.
    // ⚠️ Liste lue AVANT l'import, chaque fiche servant une seule fois : deux homonymes du même
    // fichier restent deux personnes.
    const known = rows.some((r) => !str(r?.email))
      ? await prisma.clubMembership.findMany({
          where: {
            clubId,
            user: { OR: [
              { email: { endsWith: `@${NO_MAIL_DOMAIN}`, mode: 'insensitive' } },
              { email: { endsWith: `@${GUEST_EMAIL_DOMAIN}`, mode: 'insensitive' } },
            ] },
          },
          select: { membershipNo: true, user: { select: { firstName: true, lastName: true, phone: true, birthDate: true } } },
        })
      : [];
    const norm = (v: string) => v.trim().toLocaleLowerCase('fr');
    const conflicts = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a !== b;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const firstName = str(r.firstName);
      const lastName = str(r.lastName);
      // La ligne annoncée est celle du TABLEUR : en-tête compris, la 1ʳᵉ donnée est en ligne 2.
      const line = i + 2;
      const name = `${firstName} ${lastName}`.trim() || `ligne ${line}`;
      if (!firstName || !lastName) { rejected.push({ line, name, reason: 'Prénom ou nom manquant' }); continue; }

      const rawBirth = str(r.birthDate);
      // ⚠️ Format ISO STRICT ici : la tolérance sur « 14/03/1985 » appartient au parseur client.
      // L'accepter aussi côté serveur ferait deux grammaires de date à garder d'accord.
      const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(rawBirth) ? rawBirth : null;

      if (!str(r.email)) {
        const at = known.findIndex((m) =>
          norm(m.user.firstName) === norm(firstName) && norm(m.user.lastName) === norm(lastName)
          && !conflicts(m.membershipNo, str(r.membershipNo))
          && !conflicts(m.user.birthDate?.toISOString().slice(0, 10), birthDate)
          && !conflicts(m.user.phone, str(r.phone)));
        if (at >= 0) { known.splice(at, 1); attached++; continue; }
      }

      try {
        const out = await this.createMember(clubId, {
          firstName, lastName,
          email: str(r.email) || null,
          phone: str(r.phone) || undefined,
          membershipNo: str(r.membershipNo) || undefined,
          birthDate,
          // ⚠️ Un licencié sans email NI téléphone est le cas NORMAL d'un fichier ADOC (les
          // enfants de l'école surtout) : l'import est le seul appelant qui l'accepte.
          allowNoContact: true,
        });
        if (out.existed) attached++; else created++;
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERREUR';
        rejected.push({
          line, name,
          reason: code === 'USER_NOT_FOUND' ? 'Adresse réservée à la plateforme'
            : code === 'VALIDATION_ERROR' ? 'Ligne incomplète'
            : code,
        });
      }
    }

    return { created, attached, rejected, total: rows.length };
  }

  /** Refuse l'opération si le membre détient un rôle back-office (même règle que removeMember). */
  private async assertNotStaff(clubId: string, userId: string) {
    const staff = await prisma.clubMember.findUnique({
      where: { userId_clubId: { userId, clubId } }, select: { role: true },
    });
    if (staff) throw new Error('MEMBER_IS_STAFF');
  }

  // Champs du COMPTE joueur (globaux, partagés entre clubs) éditables par le staff — l'email,
  // identifiant de connexion, n'en fait jamais partie. Libellés pour la note de traçage.
  private static readonly USER_FIELD_LABELS: Record<string, string> = {
    firstName: 'prénom', lastName: 'nom', phone: 'téléphone', birthDate: 'date de naissance',
    sex: 'sexe', address: 'adresse', postalCode: 'code postal', city: 'ville', pseudo: 'pseudo',
  };

  async updateMembership(
    clubId: string, membershipId: string,
    params: {
      isSubscriber?: boolean; membershipNo?: string | null; status?: 'ACTIVE' | 'BLOCKED'; note?: string | null;
      phone?: string | null; firstName?: string; lastName?: string;
      birthDate?: string | null; sex?: 'MALE' | 'FEMALE' | null;
      address?: string | null; postalCode?: string | null; city?: string | null;
      pseudo?: string | null;
    },
    actorUserId?: string,
  ) {
    const m = await prisma.clubMembership.findUnique({ where: { id: membershipId }, select: { clubId: true, userId: true } });
    if (!m || m.clubId !== clubId) throw new Error('MEMBER_NOT_FOUND');
    if (params.status === 'BLOCKED') await this.assertNotStaff(clubId, m.userId);

    // --- Champs du compte joueur (User global — même mouvement que phone historiquement) ---
    const userData: Record<string, unknown> = {};
    const touched: string[] = [];
    const optional = (key: 'phone' | 'address' | 'postalCode' | 'city') => {
      if (params[key] === undefined) return;
      userData[key] = params[key]?.toString().trim() || null;
      touched.push(key);
    };
    optional('phone'); optional('address'); optional('postalCode'); optional('city');
    for (const key of ['firstName', 'lastName'] as const) {
      if (params[key] === undefined) continue;
      const v = params[key]?.toString().trim() ?? '';
      if (!v) throw new Error('VALIDATION_ERROR'); // un compte garde toujours un nom (jamais null/vide)
      userData[key] = v; touched.push(key);
    }
    // `params.pseudo` n'est plus traité (2026-07-29) : le staff n'attribue plus de pseudo
    // depuis la fiche membre, les joueurs sont affichés sous « Prénom Nom ».
    if (params.birthDate !== undefined) {
      if (params.birthDate === null) userData.birthDate = null;
      else {
        const s = String(params.birthDate);
        const parsed = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s) : null;
        if (!parsed || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== s) throw new Error('VALIDATION_ERROR');
        userData.birthDate = parsed;
      }
      touched.push('birthDate');
    }
    if (params.sex !== undefined) {
      if (params.sex !== null && params.sex !== 'MALE' && params.sex !== 'FEMALE') throw new Error('VALIDATION_ERROR');
      userData.sex = params.sex; touched.push('sex');
    }
    if (touched.length > 0) {
      await prisma.user.update({ where: { id: m.userId }, data: userData });
      // Traçage : le journal de notes sert d'audit (best-effort, jamais bloquant).
      if (actorUserId) {
        const labels = touched.map((k) => ClubService.USER_FIELD_LABELS[k]).join(', ');
        await prisma.memberNote.create({
          data: { clubId, userId: m.userId, authorId: actorUserId, body: `✎ Profil modifié : ${labels}` },
        }).catch((e) => console.error('[members] note de traçage échouée:', e));
      }
    }

    return prisma.clubMembership.update({
      where: { id: membershipId },
      data: {
        ...(params.isSubscriber !== undefined ? { isSubscriber: params.isSubscriber } : {}),
        ...(params.membershipNo !== undefined ? { membershipNo: params.membershipNo?.toString().trim() || null } : {}),
        ...(params.status !== undefined ? { status: params.status } : {}),
        ...(params.note !== undefined ? { note: params.note?.toString().trim() || null } : {}),
      },
    });
  }

  async setMemberBlocked(clubId: string, membershipId: string, blocked: boolean) {
    const m = await prisma.clubMembership.findUnique({ where: { id: membershipId }, select: { clubId: true, userId: true } });
    if (!m || m.clubId !== clubId) throw new Error('MEMBER_NOT_FOUND');
    // Bloquer un membre détenant un rôle staff est refusé (révoquer d'abord son rôle) ; le
    // déblocage reste toujours permis (état pouvant précéder une promotion).
    if (blocked) await this.assertNotStaff(clubId, m.userId);
    return prisma.clubMembership.update({ where: { id: membershipId }, data: { status: blocked ? 'BLOCKED' : 'ACTIVE' } });
  }

  async removeMember(clubId: string, membershipId: string) {
    const m = await prisma.clubMembership.findUnique({ where: { id: membershipId }, select: { clubId: true, userId: true } });
    if (!m || m.clubId !== clubId) throw new Error('MEMBER_NOT_FOUND');
    // Un membre qui détient un rôle staff (OWNER/ADMIN/STAFF) ne peut pas être retiré du fichier :
    // il faut d'abord révoquer son rôle (route staff-role, réservée ADMIN+). Check + delete dans une
    // transaction (Read Committed) : une promotion strictement concurrente peut passer entre les deux —
    // résiduel accepté (récupérable en ré-ajoutant le membre puis révoquant son rôle).
    await prisma.$transaction(async (tx) => {
      const staff = await tx.clubMember.findUnique({
        where: { userId_clubId: { userId: m.userId, clubId } }, select: { role: true },
      });
      if (staff) throw new Error('MEMBER_IS_STAFF');
      await tx.clubMembership.delete({ where: { id: membershipId } });
    });
  }

  /**
   * Auto-service : le joueur quitte lui-même un club (sort du fichier membres). Même garde
   * que removeMember (un rôle staff doit d'abord être révoqué) — pas de cas « dernier OWNER »
   * séparé, la règle s'applique à tout rôle staff. L'adhésion se recrée automatiquement à la
   * prochaine réservation/join dans ce club (ensureActiveMembership, holdSlot) : ce n'est pas
   * un bannissement, juste une remise à zéro du fichier membres.
   *
   * ⚠️ Une adhésion BLOCKED ne peut PAS être quittée : la ligne absente, la prochaine
   * réservation en recréerait une ACTIVE (assertMembershipAndWindow) — quitter puis réserver
   * effacerait son propre blocage. Même résiduel de course que la garde staff (un blocage
   * strictement concurrent au départ peut passer entre la lecture et le delete).
   */
  async leaveClub(clubId: string, userId: string) {
    const m = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } }, select: { id: true, status: true } });
    if (!m) throw new Error('MEMBERSHIP_NOT_FOUND');
    if (m.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
    await prisma.$transaction(async (tx) => {
      const staff = await tx.clubMember.findUnique({
        where: { userId_clubId: { userId, clubId } }, select: { role: true },
      });
      if (staff) throw new Error('MEMBER_IS_STAFF');
      await tx.clubMembership.delete({ where: { id: m.id } });
    });
  }

  /** Recherche de membres actifs par nom/prénom (pour choisir un coéquipier) ; requête vide = liste de parcours (≤20). Réservé aux membres actifs du club. */
  async searchMembers(slug: string, callerUserId: string, q: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const caller = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: callerUserId, clubId: club.id } },
      select: { status: true },
    });
    if (!caller || caller.status !== 'ACTIVE') throw new Error('MEMBERSHIP_REQUIRED');

    const query = (q ?? '').trim();
    const members = await prisma.clubMembership.findMany({
      where: {
        clubId: club.id,
        status: 'ACTIVE',
        userId: { not: callerUserId },
        user: {
          isSuperAdmin: false, // le compte plateforme n'apparaît jamais dans l'annuaire d'un club
          // La démo générale est ouverte à tous : seuls ses joueurs fictifs s'y trouvent.
          ...(slug === PUBLIC_DEMO_SLUG ? { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } } : {}),
          ...(query
            ? { OR: [{ firstName: { contains: query, mode: 'insensitive' } }, { lastName: { contains: query, mode: 'insensitive' } }] }
            : {}),
        },
      },
      orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
      take: MEMBER_SEARCH_LIMIT,
      select: { user: { select: { id: true, firstName: true, lastName: true, acceptsFriendRequests: true } } },
    });
    const userIds = members.map((m) => m.user.id);
    const sportKey = await resolvePreferredSportKey(callerUserId);
    const levels = await this.ratingService.getLevelsForUsers(userIds, sportKey);
    // Annoter le lien de suivi avec le caller (1 requête sur les ids retournés, sens A↔B).
    const links = await prisma.follow.findMany({
      where: {
        OR: [
          { followerId: callerUserId, followingId: { in: userIds } },
          { followerId: { in: userIds }, followingId: callerUserId },
        ],
      },
      select: { followerId: true, followingId: true },
    });
    const iFollowSet = new Set(links.filter((l) => l.followerId === callerUserId).map((l) => l.followingId));
    const followsMe  = new Set(links.filter((l) => l.followingId === callerUserId).map((l) => l.followerId));

    // Annoter la relation d'amitié (paire canonique) en une requête sur les ids retournés.
    const fr = await prisma.friendship.findMany({
      where: {
        OR: [
          { userAId: callerUserId, userBId: { in: userIds } },
          { userBId: callerUserId, userAId: { in: userIds } },
        ],
      },
      select: { userAId: true, userBId: true, status: true, requestedById: true },
    });
    const frByOther = new Map<string, { status: string; requestedById: string }>();
    for (const f of fr) {
      const other = f.userAId === callerUserId ? f.userBId : f.userAId;
      frByOther.set(other, { status: f.status, requestedById: f.requestedById });
    }

    return members.map((m) => {
      const rel = frByOther.get(m.user.id);
      const friend: { status: 'none' | 'pending_out' | 'pending_in' | 'friends'; requestable: boolean } = !rel
        ? { status: 'none', requestable: !!m.user.acceptsFriendRequests }
        : rel.status === 'ACCEPTED'
          ? { status: 'friends', requestable: false }
          : { status: rel.requestedById === callerUserId ? 'pending_out' : 'pending_in', requestable: false };
      return {
        id: m.user.id,
        firstName: m.user.firstName,
        lastName: m.user.lastName,
        level: levels[m.user.id] ?? null,
        iFollow: iFollowSet.has(m.user.id),
        mutual: iFollowSet.has(m.user.id) && followsMe.has(m.user.id),
        friend,
      };
    });
  }

  /** Classement du club pour un sport : membres ACTIFS opt-in avec >= MIN_RANKED_MATCHES, triés par niveau. */
  /**
   * Ce que le classement ne disait pas : **le mouvement**. Pour chaque joueur classé, sa
   * progression sur 30 jours et la date de son dernier match — de quoi trier par « qui monte »
   * et par « qui joue encore », et de quoi distinguer un 4.2 qui grimpe d'un 4.2 endormi
   * depuis trois mois. Un rang seul ne dit rien de tout ça, et c'est précisément ce qu'un
   * joueur cherche avant de proposer une partie.
   *
   * ⚠️ **Fenêtre bornée à 90 jours**, pas tout l'historique : une seule requête pour tout le
   * club, et la question posée n'a de sens que récente. Conséquence assumée : un joueur muet
   * depuis plus de 90 jours ressort avec `lastPlayedAt: null` — l'écran dit « pas joué depuis
   * 3 mois », il n'invente pas une date.
   *
   * ⚠️ `ratingBefore`/`ratingAfter` sont **déjà sur l'échelle d'affichage 0-8** (cf.
   * rating/recompute.ts, qui applique `ratingToLevel` avant écriture) : le delta est
   * directement comparable au `displayLevel` affiché à côté de lui. Le convertir une 2ᵉ fois
   * donnerait des dixièmes de rien.
   *
   * ⚠️ Le delta se lit `dernier.ratingAfter − premier.ratingBefore` sur la fenêtre, JAMAIS
   * `niveau actuel − premier.ratingAfter` : `after` du premier match inclut déjà l'effet de ce
   * match, la progression serait amputée de son premier pas.
   */
  private async leaderboardMotion(
    userIds: string[],
    sportId: string,
  ): Promise<Map<string, { delta30d: number | null; lastPlayedAt: string | null }>> {
    const out = new Map<string, { delta30d: number | null; lastPlayedAt: string | null }>();
    if (userIds.length === 0) return out;
    const now = Date.now();
    const since90 = new Date(now - 90 * 86400e3);
    const since30 = now - 30 * 86400e3;

    // ⚠️ Aucune condition sur `ratingAfter` ici : la pastille de vie répond à « a-t-il joué
    // récemment », question qui ne doit RIEN devoir au niveau. Filtrer dessus annonçait
    // « pas joué depuis 3 mois » à un joueur sorti du terrain la veille, dès que le niveau
    // n'avait pas (encore) été appliqué sur la ligne. Le DELTA, lui, en dépend, et se garde
    // ligne par ligne plus bas.
    const rows = await prisma.matchPlayer.findMany({
      where: {
        userId: { in: userIds },
        match: { sportId, status: 'CONFIRMED', playedAt: { gte: since90 } },
      },
      orderBy: { match: { playedAt: 'asc' } },
      select: { userId: true, ratingBefore: true, ratingAfter: true, match: { select: { playedAt: true } } },
    });

    // Niveau d'ENTRÉE dans la fenêtre de 30 j, mémorisé au premier match rencontré (les lignes
    // arrivent triées du plus ancien au plus récent).
    const entryLevel = new Map<string, number>();

    for (const r of rows) {
      const at = r.match.playedAt;
      const cur = out.get(r.userId) ?? { delta30d: null, lastPlayedAt: null };
      cur.lastPlayedAt = at.toISOString();          // lignes triées croissant → la dernière gagne
      // ⚠️ `null` (rien à dire) ≠ `0` (a joué sans bouger) : une ligne sans niveau appliqué ne
      // doit pas entrer dans le calcul, sinon `ratingAfter - entryLevel` vaut 0 et fait passer
      // un joueur dont on ignore le mouvement pour un joueur stable.
      if (at.getTime() >= since30 && r.ratingAfter !== null) {
        if (!entryLevel.has(r.userId)) entryLevel.set(r.userId, r.ratingBefore ?? r.ratingAfter);
        cur.delta30d = Math.round((r.ratingAfter - (entryLevel.get(r.userId) as number)) * 10) / 10;
      }
      out.set(r.userId, cur);
    }
    return out;
  }

  /**
   * Le classement du club.
   *
   * ⚠️ Lecture PUBLIQUE depuis le 2026-08-11 (`callerUserId` peut être `null`) : la page est
   * l'une de celles qu'on montre à un club qu'on démarche, et le mail de prospection promet
   * « rien à créer ». Même geste que `/reserver`, ouvert le 2026-08-10.
   * Ce qui protège n'est PAS l'adhésion, ce sont trois choses qui restent : l'**opt-in**
   * `showInLeaderboard` de chaque joueur (faux par défaut, il choisit d'y figurer), le
   * `noindex` de la page, et le fait qu'on n'y publie que nom + niveau — ce que `/parties`,
   * publique elle aussi, montre déjà de tout joueur inscrit à une partie ouverte.
   * ⚠️ Un membre connecté reste traité comme avant : l'adhésion conditionne `me` (sa place),
   * pas la lecture.
   */
  async clubLeaderboard(slug: string, callerUserId: string | null, sportKey = 'padel') {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true, levelSystemEnabled: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    if (callerUserId) {
      const caller = await prisma.clubMembership.findUnique({
        where: { userId_clubId: { userId: callerUserId, clubId: club.id } },
        select: { status: true },
      });
      if (!caller || caller.status !== 'ACTIVE') throw new Error('MEMBERSHIP_REQUIRED');
    }
    if (!club.levelSystemEnabled) throw new Error('LEVEL_SYSTEM_DISABLED');

    const sport = await prisma.sport.findUnique({ where: { key: sportKey }, select: { id: true } });
    if (!sport) throw new Error('SPORT_NOT_FOUND');

    const rows = await prisma.clubMembership.findMany({
      where: {
        clubId: club.id,
        status: 'ACTIVE',
        user: {
          isSuperAdmin: false,
          showInLeaderboard: true,
          playerRatings: { some: { sportId: sport.id, matchesPlayed: { gte: MIN_RANKED_MATCHES } } },
        },
      },
      select: {
        user: {
          select: {
            id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true,
            playerRatings: { where: { sportId: sport.id }, select: { displayLevel: true, rating: true, matchesPlayed: true } },
          },
        },
      },
    });

    // Diversité d'adversaires — garde-fou contre les matchs fabriqués entre complices.
    // Quatre joueurs qui ne se rencontrent qu'entre eux plafonnent à 3 adversaires, même en
    // faisant tourner les équipes : ils ne se sont mesurés à personne, ils ne sont donc pas
    // comparables au reste du club. Leur NIVEAU reste intact (parties ouvertes comprises),
    // seule la place au classement est refusée. Scopé à CE club, comme le classement lui-même.
    const clubMatches = await prisma.match.findMany({
      where: { clubId: club.id, sportId: sport.id, status: 'CONFIRMED', competitive: true },
      select: { players: { select: { userId: true, team: true } } },
    });
    const opponents = distinctOpponents(clubMatches);

    const ranked = rows
      .map((m) => ({ u: m.user, r: m.user.playerRatings[0] }))
      .filter((x) => x.r)
      .filter((x) => (opponents.get(x.u.id) ?? 0) >= MIN_DISTINCT_OPPONENTS)
      .sort((a, b) => b.r.displayLevel - a.r.displayLevel || b.r.rating - a.r.rating);

    const motion = await this.leaderboardMotion(ranked.map((x) => x.u.id), sport.id);

    const entries = ranked.map((x, i) => ({
      rank: i + 1,
      userId: x.u.id,
      firstName: x.u.firstName,
      lastName: x.u.lastName,
      pseudo: x.u.pseudo,
      avatarUrl: x.u.avatarUrl,
      level: x.r.displayLevel,
      tier: namedTier(x.r.displayLevel),
      matchesPlayed: x.r.matchesPlayed,
      ...(motion.get(x.u.id) ?? { delta30d: null, lastPlayedAt: null }),
    }));

    // ⚠️ Un visiteur sans compte n'a pas de place au classement : `me` vaut `null`, jamais un
    // objet à zéro. « Il vous manque 5 matchs » adressé à quelqu'un qui n'a pas de compte serait
    // un non-sens, et `optedIn: false` le pousserait vers un réglage qu'il ne peut pas atteindre.
    if (!callerUserId) return { sport: sportKey, entries, me: null };

    // meUser (niveau/opt-in) et le bilan V/D du club sont indépendants → en parallèle.
    const [meUser, stats] = await Promise.all([
      prisma.user.findUnique({
        where: { id: callerUserId },
        select: { showInLeaderboard: true, playerRatings: { where: { sportId: sport.id }, select: { displayLevel: true, matchesPlayed: true } } },
      }),
      this.computeClubMatchStats(club.id, callerUserId, sport.id),
    ]);
    const myRating = meUser?.playerRatings[0] ?? null;
    const matchesPlayed = myRating?.matchesPlayed ?? 0;
    const myRank = entries.find((e) => e.userId === callerUserId)?.rank ?? null;

    // matchesPlayed = compteur GLOBAL (seuil de classement) ; wins+losses = CE club, CE sport,
    // matchs CONFIRMED uniquement — périmètres volontairement distincts (ils peuvent diverger).
    const me = {
      optedIn: meUser?.showInLeaderboard ?? false,
      ranked: myRank !== null,
      rank: myRank,
      level: myRating?.displayLevel ?? null,
      matchesPlayed,
      matchesToGo: Math.max(0, MIN_RANKED_MATCHES - matchesPlayed),
      // Deuxième raison possible de ne pas être classé, et la seule qui ne se déduit pas du
      // nombre de matchs : sans ce champ, l'écran dirait « il te manque 0 match » à un joueur
      // qui en a trente mais toujours contre les trois mêmes personnes.
      opponentsToGo: Math.max(0, MIN_DISTINCT_OPPONENTS - (opponents.get(callerUserId) ?? 0)),
      wins: stats.wins,
      losses: stats.losses,
      streak: stats.streak,
    };

    return { sport: sportKey, entries, me };
  }

  /** Bilan V/D + série d'un joueur pour un club + sport donnés (matchs CONFIRMED). Partagé classement/profil. */
  private async computeClubMatchStats(clubId: string, userId: string, sportId: string): Promise<ResultStats> {
    const rows = await prisma.matchPlayer.findMany({
      where: { userId, match: { clubId, status: 'CONFIRMED', sportId } },
      orderBy: { match: { playedAt: 'desc' } },
      select: { team: true, match: { select: { winningTeam: true, playedAt: true } } },
    });
    return computeResultStats(rows.map((mp) => ({ team: mp.team, winningTeam: mp.match.winningTeam, playedAt: mp.match.playedAt })));
  }

  /** Bilan V/D + série du joueur connecté, scopé à ce club + sport (défaut padel) — pour le profil. */
  async myClubMatchStats(slug: string, userId: string, sportKey = 'padel'): Promise<ResultStats> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } },
      select: { status: true },
    });
    if (!m || m.status !== 'ACTIVE') throw new Error('MEMBERSHIP_REQUIRED');
    const sport = await prisma.sport.findUnique({ where: { key: sportKey }, select: { id: true } });
    if (!sport) throw new Error('SPORT_NOT_FOUND');
    return this.computeClubMatchStats(club.id, userId, sport.id);
  }

  /** Adhésion du joueur connecté à ce club (licence / statut / date d'adhésion). */
  async getMyMembership(slug: string, userId: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } },
      select: { membershipNo: true, status: true, isSubscriber: true, createdAt: true },
    });
    if (!m) throw new Error('MEMBERSHIP_REQUIRED');
    return {
      membershipNo: m.membershipNo,
      status: m.status,
      isSubscriber: m.isSubscriber,
      since: m.createdAt.toISOString(),
    };
  }

  /** Le club a-t-il déjà une carte enregistrée (empreinte no-show) pour ce joueur ? */
  async getMyCardStatus(slug: string, userId: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const sc = await prisma.clubStripeCustomer.findUnique({
      where: { clubId_userId: { clubId: club.id, userId } },
      select: { defaultPaymentMethodId: true },
    });
    return { hasCardOnFile: !!sc?.defaultPaymentMethodId };
  }

  /** Le joueur renseigne / corrige sa propre licence (n° adhérent) pour ce club. */
  async setMyMembership(slug: string, userId: string, membershipNo: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } },
      select: { id: true, status: true },
    });
    if (!m) throw new Error('MEMBERSHIP_REQUIRED');
    if (m.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
    const value = (membershipNo ?? '').trim();
    if (!value) throw new Error('VALIDATION_ERROR');
    return prisma.clubMembership.update({
      where: { id: m.id },
      data: { membershipNo: value },
      select: { membershipNo: true, status: true, isSubscriber: true },
    });
  }

  /** Sports activés par un club, chacun avec ce qui le retient (cf. attachSportBlockers). */
  async listClubSports(clubId: string) {
    const rows = await prisma.clubSport.findMany({ where: { clubId }, select: CLUB_SPORT_SELECT, orderBy: { createdAt: 'asc' } });
    return attachSportBlockers(clubId, rows, prisma);
  }

  /**
   * Applique un lot de changements Sports (ajout de sport + durées proposées) en une seule
   * transaction — tout ou rien. `items` = uniquement les lignes qui diffèrent de la baseline
   * (le diff est calculé côté front, cf. `buildSportsBatchBody`). Enregistrement différé de
   * l'onglet Sports de /admin/settings (avant : chaque action était persistée immédiatement).
   */
  async applySportsBatch(
    clubId: string,
    items: { sportId: string; durationsMin: number[] }[],
    removedSportIds: string[] = [],
  ) {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.clubSport.findMany({ where: { clubId }, select: { id: true, sportId: true } });
      const existingIds = new Set(existing.map((e) => e.sportId));

      // 0) Un même sportId ne peut apparaître qu'une fois par lot (sinon double create → P2002,
      // ou double update en silencieux last-write-wins) — rejeté explicitement, avant tout accès DB.
      const seenIds = new Set<string>();
      for (const item of items) {
        if (seenIds.has(item.sportId)) throw new Error('VALIDATION_ERROR');
        seenIds.add(item.sportId);
      }

      // 0 bis) Retraits. Un sport à la fois modifié et retiré est une incohérence du brouillon,
      // pas un arbitrage à trancher ici (l'ordre d'application déciderait en silence).
      const toRemove = Array.from(new Set(removedSportIds));
      for (const sportId of toRemove) {
        if (seenIds.has(sportId)) throw new Error('VALIDATION_ERROR');
      }
      // Un sport non activé n'a rien à retirer : c'est déjà l'état voulu, on l'ignore.
      const removable = existing.filter((e) => toRemove.includes(e.sportId));

      // 1) Valider TOUT le lot avant d'appliquer quoi que ce soit (tout ou rien).
      const plan: { sportId: string; already: boolean; durationsMin: number[] }[] = [];
      for (const item of items) {
        const already = existingIds.has(item.sportId);
        let valid: number[] = [];
        if (item.durationsMin.length > 0) {
          valid = Array.from(new Set(item.durationsMin))
            .filter((d) => Number.isInteger(d) && d >= 15 && d <= 240 && d % 15 === 0)
            .sort((a, b) => a - b);
          if (valid.length === 0) throw new Error('VALIDATION_ERROR');
        } else if (already) {
          throw new Error('VALIDATION_ERROR'); // un sport déjà activé garde au moins une durée
        }
        if (!already) {
          const sport = await tx.sport.findUnique({ where: { id: item.sportId }, select: { id: true, published: true } });
          if (!sport || !sport.published) throw new Error('SPORT_NOT_FOUND');
        }
        plan.push({ sportId: item.sportId, already, durationsMin: valid });
      }

      // 1 bis) Un sport ne se retire QUE s'il est vide. Supprimer la ligne emporterait ses
      // terrains (Resource.clubSport est en Cascade) — et échouerait de toute façon en erreur
      // FK brute dès qu'un terrain porte une réservation (Reservation.resource est en Restrict).
      // ⚠️ Les terrains sont comptés SANS filtrer isActive : un terrain désactivé existe encore.
      // ⚠️ Les séries d'animations sont comptées comme les autres alors que
      // ClubEventSeries.clubSportId n'a AUCUNE relation Prisma, donc aucune FK : sans ce compte,
      // la série survivrait en pointant dans le vide, sans la moindre erreur.
      for (const cs of removable) {
        const [resources, tournaments, events, series] = await Promise.all([
          tx.resource.count({ where: { clubSportId: cs.id } }),
          tx.tournament.count({ where: { clubSportId: cs.id } }),
          tx.clubEvent.count({ where: { clubSportId: cs.id } }),
          tx.clubEventSeries.count({ where: { clubSportId: cs.id } }),
        ]);
        if (resources + tournaments + events + series > 0) throw new Error('SPORT_IN_USE');
      }

      // 2) Appliquer — le lot entier est déjà validé.
      for (const cs of removable) {
        await tx.clubSport.delete({ where: { clubId_sportId: { clubId, sportId: cs.sportId } } });
      }
      for (const p of plan) {
        if (p.already) {
          await tx.clubSport.update({
            where: { clubId_sportId: { clubId, sportId: p.sportId } },
            data: { durationsMin: p.durationsMin },
          });
        } else {
          await tx.clubSport.create({
            data: { clubId, sportId: p.sportId, ...(p.durationsMin.length ? { durationsMin: p.durationsMin } : {}) },
          });
        }
      }

      // Même forme que listClubSports : le client repose cette réponse en baseline, elle doit
      // donc porter `removable`/`blockers` — sans quoi l'écran les perdrait après enregistrement.
      const rows = await tx.clubSport.findMany({ where: { clubId }, select: CLUB_SPORT_SELECT, orderBy: { createdAt: 'asc' } });
      return attachSportBlockers(clubId, rows, tx);
    });
  }

  /** Met à jour les durées proposées pour un sport du club (ex. padel: 1h30 par défaut). */
  async updateClubSport(clubSportId: string, clubId: string, durationsMin: number[]) {
    const cs = await prisma.clubSport.findUnique({ where: { id: clubSportId }, select: { clubId: true } });
    if (!cs || cs.clubId !== clubId) throw new Error('CLUB_SPORT_NOT_FOUND');

    const valid = Array.from(new Set(durationsMin))
      .filter((d) => Number.isInteger(d) && d >= 15 && d <= 240 && d % 15 === 0)
      .sort((a, b) => a - b);
    if (valid.length === 0) throw new Error('VALIDATION_ERROR');

    return prisma.clubSport.update({ where: { id: clubSportId }, data: { durationsMin: valid } });
  }

  /** Active un sport pour un club (idempotent). */
  async addClubSport(clubId: string, sportId: string) {
    const sport = await prisma.sport.findUnique({ where: { id: sportId }, select: { id: true, published: true } });
    if (!sport || !sport.published) throw new Error('SPORT_NOT_FOUND');
    return prisma.clubSport.upsert({
      where: { clubId_sportId: { clubId, sportId } },
      update: {},
      create: { clubId, sportId },
    });
  }
}
