import { Prisma } from '@prisma/client';
import bcrypt from 'bcrypt';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { slugify, RESERVED_SLUGS } from '../club/club.service';
import { geocodeAddress } from './geo.service';
import { siretIsValidFormat, checkSiret } from './siret.service';
import { tierFor, tierPriceCents, BillingInterval } from '../platformBilling/tiers';
import { billingState, BillingState, aggregateBilling, PlatformBillingService } from '../platformBilling/platformBilling.service';
import { lastMonths, bucketByMonth } from './platformStats.service';
import { LEGAL_VERSIONS } from '../../content/legalVersions';
import { invalidateClubAvailability } from '../reservation/availabilityCache';
import { cancelImmediately, pauseCollection, resumeCollection } from '../platformBilling/stripeBilling';

export interface CreateClubByPlatformParams {
  club: { name: string; address?: string; city?: string; timezone?: string; sportKey?: string; siret?: string };
  // `attachExisting` : nommer gérant un compte QUI EXISTE DÉJÀ, au lieu d'en créer un. Cas
  // courant depuis que la création en libre-service est fermée — le gérant qu'on installe est
  // très souvent déjà joueur sur Palova, et son adresse butait alors sur EMAIL_TAKEN sans
  // qu'aucune autre surface ne puisse lui donner son club. Le drapeau est EXPLICITE : rattacher
  // en silence donnerait un club à un inconnu sur une simple faute de frappe dans l'adresse.
  owner: { firstName?: string; lastName?: string; email: string; password?: string; attachExisting?: boolean };
}

/** Réponse de `findOwnerCandidate` : de quoi VÉRIFIER l'identité avant de rattacher. */
export type OwnerCandidate =
  | { found: false }
  | { found: true; id: string; firstName: string; lastName: string };

export interface PlatformStats {
  clubs: { total: number; active: number; suspended: number };
  users: number;
  reservations: number;
  tournaments: number;
  billing: { mrrCents: number; byTier: number[]; toRegularize: number; pastDue: number };
}

export class PlatformService {
  private billing = new PlatformBillingService();

  /** Statistiques globales de la plateforme. */
  async getStats(): Promise<PlatformStats> {
    // Compteurs indépendants (pas de transaction) : sous forte charge, active+suspended peut différer de total. Acceptable pour un tableau de bord.
    const [total, active, suspended, users, reservations, tournaments, billingClubs] = await Promise.all([
      prisma.club.count(),
      prisma.club.count({ where: { status: 'ACTIVE' } }),
      prisma.club.count({ where: { status: 'SUSPENDED' } }),
      // Exclut les comptes anonymisés (suppression RGPD) : sans ce filtre le compteur inclut
      // des comptes qui n'existent plus pour l'utilisateur (audit superadmin §5.2).
      prisma.user.count({ where: { deletedAt: null } }),
      // CONFIRMED seulement : aligné avec /superadmin/stats (usageStats), qui filtre déjà ainsi.
      // Comptait auparavant tous statuts (dont CANCELLED), affichant un nombre différent du
      // drill-down sous le même mot « Réservations » (audit superadmin §5.1).
      prisma.reservation.count({ where: { status: 'CONFIRMED' } }),
      prisma.tournament.count(),
      prisma.club.findMany({
        where: { status: 'ACTIVE' },
        select: {
          activeMemberCount: true, billingExempt: true,
          platformSubscription: { select: { status: true, tier: true, interval: true } },
        },
      }),
    ]);

    // MRR (abonnement annuel ramené au mois) + répartition par palier observé.
    const agg = aggregateBilling(billingClubs);
    return {
      clubs: { total, active, suspended }, users, reservations, tournaments,
      billing: {
        mrrCents: agg.mrrCents, byTier: agg.byTierObserved,
        toRegularize: agg.toRegularize, pastDue: agg.pastDue,
      },
    };
  }

  /** Tous les clubs (tous statuts), avec gérants OWNER, compteurs et statut billing. */
  async listClubs() {
    const clubs = await prisma.club.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        members: {
          where: { role: 'OWNER' },
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        _count: { select: { clubMemberships: true, resources: true } },
        slugAliases: { select: { slug: true }, orderBy: { createdAt: 'asc' } },
        platformSubscription: {
          select: { status: true, tier: true, interval: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
        },
      },
    });
    return clubs.map((c) => {
      const observedTier = tierFor(c.activeMemberCount);
      const liveSub = c.platformSubscription && c.platformSubscription.status !== 'canceled'
        ? c.platformSubscription : null;
      return {
        id: c.id,
        slug: c.slug,
        name: c.name,
        city: c.city,
        status: c.status,
        createdAt: c.createdAt,
        owners: c.members.map((m) => m.user),
        counts: { adherents: c._count.clubMemberships, resources: c._count.resources },
        aliases: c.slugAliases.map((a) => a.slug),
        billing: {
          activeMembers: c.activeMemberCount,
          observedTier,
          state: billingState({
            billingExempt: c.billingExempt, observedTier, subscription: c.platformSubscription,
          }) as BillingState,
          exempt: c.billingExempt,
          subscribedTier: liveSub ? liveSub.tier : null,
          subscription: liveSub
            ? {
                status: liveSub.status, tier: liveSub.tier, interval: liveSub.interval as BillingInterval,
                currentPeriodEnd: liveSub.currentPeriodEnd, cancelAtPeriodEnd: liveSub.cancelAtPeriodEnd,
              }
            : null,
        },
      };
    });
  }

  /** Fiche club détaillée pour le drill-down superadmin (/superadmin/clubs/[id]). */
  async getClubDetail(id: string) {
    const now = new Date();
    const club = await prisma.club.findUnique({
      where: { id },
      include: {
        members: {
          where: { role: 'OWNER' },
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        slugAliases: { select: { slug: true }, orderBy: { createdAt: 'asc' } },
        platformSubscription: {
          select: { status: true, tier: true, interval: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
        },
        _count: { select: { clubMemberships: true, resources: true, tournaments: true, clubEvents: true } },
      },
    });
    if (!club) throw new Error('CLUB_NOT_FOUND');

    const months = lastMonths(12, now);
    const since = new Date(`${months[0]}-01T00:00:00Z`);
    const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [snapshots, invoices, reservations, reservations30d, lastReservation] = await Promise.all([
      prisma.clubMemberSnapshot.findMany({
        where: { clubId: id }, orderBy: { month: 'desc' }, take: 12,
        select: { month: true, activeMembers: true, observedTier: true },
      }),
      prisma.platformInvoice.findMany({
        where: { clubId: id }, orderBy: { createdAt: 'desc' }, take: 24,
      }),
      prisma.reservation.findMany({
        where: { resource: { clubId: id }, status: 'CONFIRMED', createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      prisma.reservation.count({
        where: { resource: { clubId: id }, status: 'CONFIRMED', createdAt: { gte: since30 } },
      }),
      prisma.reservation.findFirst({
        where: { resource: { clubId: id }, status: 'CONFIRMED' },
        orderBy: { createdAt: 'desc' }, select: { createdAt: true },
      }),
    ]);

    const observedTier = tierFor(club.activeMemberCount);
    const liveSub = club.platformSubscription && club.platformSubscription.status !== 'canceled'
      ? club.platformSubscription : null;
    const counts = bucketByMonth(reservations.map((r) => r.createdAt), months);

    return {
      id: club.id,
      slug: club.slug,
      name: club.name,
      city: club.city,
      address: club.address,
      timezone: club.timezone,
      status: club.status,
      createdAt: club.createdAt,
      siret: club.siret,
      siretLegalName: club.siretLegalName,
      // Miroir de createdAt/activeMemberCountAt : Date brute (ou null), sérialisée en ISO par res.json().
      siretVerifiedAt: club.siretVerifiedAt,
      aliases: club.slugAliases.map((a) => a.slug),
      owners: club.members.map((m) => m.user),
      counts: {
        adherents: club._count.clubMemberships,
        resources: club._count.resources,
        tournaments: club._count.tournaments,
        events: club._count.clubEvents,
      },
      // Sans ça, l'appel support n°1 (« mes joueurs ne peuvent pas payer ») est
      // indiagnostiquable depuis la console : le champ existe en base mais ce DTO recomposé
      // champ par champ le jetait (audit superadmin §10).
      stripe: { accountId: club.stripeAccountId, accountStatus: club.stripeAccountStatus },
      billing: {
        exempt: club.billingExempt,
        activeMembers: club.activeMemberCount,
        countedAt: club.activeMemberCountAt,
        observedTier,
        state: billingState({
          billingExempt: club.billingExempt, observedTier, subscription: club.platformSubscription,
        }) as BillingState,
        subscription: liveSub
          ? {
              status: liveSub.status,
              tier: liveSub.tier,
              interval: liveSub.interval as BillingInterval,
              priceCents: tierPriceCents(liveSub.tier, liveSub.interval as BillingInterval),
              currentPeriodEnd: liveSub.currentPeriodEnd,
              cancelAtPeriodEnd: liveSub.cancelAtPeriodEnd,
            }
          : null,
        snapshots: snapshots.map((s) => ({ month: s.month, activeMembers: s.activeMembers, tier: s.observedTier })),
        invoices: invoices.map((inv) => ({
          id: inv.id,
          stripeInvoiceId: inv.stripeInvoiceId,
          amountCents: inv.amountCents,
          currency: inv.currency,
          status: inv.status,
          tier: inv.tier,
          interval: inv.interval,
          periodStart: inv.periodStart,
          periodEnd: inv.periodEnd,
          paidAt: inv.paidAt,
          hostedInvoiceUrl: inv.hostedInvoiceUrl,
          createdAt: inv.createdAt,
        })),
      },
      activity: {
        reservationsByMonth: months.map((month, i) => ({ month, count: counts[i] })),
        reservations30d,
        lastReservationAt: lastReservation?.createdAt ?? null,
      },
    };
  }

  /** Exonère (ou rétablit) la facturation d'un club — clubs partenaires/pilotes. */
  async setBillingExempt(id: string, exempt: unknown) {
    if (typeof exempt !== 'boolean') throw new Error('VALIDATION_ERROR');
    try {
      const club = await prisma.club.update({
        where: { id }, data: { billingExempt: exempt },
        select: { id: true, billingExempt: true },
      });
      if (exempt) {
        const sub = await prisma.platformSubscription.findUnique({ where: { clubId: id } });
        if (sub && sub.status !== 'canceled') {
          await cancelImmediately(sub.stripeSubscriptionId);
          await prisma.platformSubscription.update({ where: { clubId: id }, data: { status: 'canceled' } });
        }
      }
      return club;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new Error('CLUB_NOT_FOUND');
      }
      throw err;
    }
  }

  /**
   * Recompte immédiatement les membres actifs d'un club et persiste le compteur — seul
   * déblocage possible pour un club créé le jour même (le cron nocturne ne passe qu'à 04h,
   * et `subscribe()` refuse net tant que `activeMemberCount` vaut 0 : cf. audit superadmin §2.1).
   */
  async recountActiveMembers(id: string) {
    const club = await prisma.club.findUnique({ where: { id }, select: { id: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const activeMemberCount = await this.billing.refreshActiveMemberCount(id, new Date());
    return { id, activeMemberCount, observedTier: tierFor(activeMemberCount) };
  }

  /** Bascule le statut d'un club (ACTIVE/SUSPENDED). */
  async setClubStatus(id: string, status: 'ACTIVE' | 'SUSPENDED') {
    // Le routeur passe le body JSON brut : on revalide le statut à l'exécution.
    if (status !== 'ACTIVE' && status !== 'SUSPENDED') throw new Error('VALIDATION_ERROR');
    try {
      const club = await prisma.club.update({ where: { id }, data: { status } });
      // Le statut entre dans le calcul mis en cache (getClubAvailability) : sans cette
      // invalidation, un club tout juste suspendu continue de servir sa grille complète
      // jusqu'au TTL de 2s (invariant CLAUDE.md, oubli relevé par l'audit superadmin §4.2).
      invalidateClubAvailability(id);
      // Une suspension est réversible : on met le prélèvement Stripe en PAUSE (jamais annulé)
      // pour que le club n'ait pas à re-souscrire s'il est réactivé demain ; la réactivation
      // lève la pause — idempotente si l'abonnement n'était pas en pause (audit superadmin §3,
      // arbitré 2026-07-30).
      const sub = await prisma.platformSubscription.findUnique({ where: { clubId: id } });
      if (sub && sub.status !== 'canceled') {
        if (status === 'SUSPENDED') await pauseCollection(sub.stripeSubscriptionId);
        else await resumeCollection(sub.stripeSubscriptionId);
      }
      return club;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new Error('CLUB_NOT_FOUND');
      }
      throw err;
    }
  }

  /**
   * Change le slug (sous-domaine) d'un club — réservé au super-admin plateforme.
   * L'ancien slug devient un alias permanent (redirection 308 côté front) réservé à vie.
   * Le club peut reprendre un de SES anciens alias (swap-back : la ligne d'alias est supprimée).
   */
  async changeClubSlug(clubId: string, rawSlug: unknown) {
    const slug = slugify(typeof rawSlug === 'string' ? rawSlug : '');
    if (!slug) throw new Error('SLUG_INVALID');
    if (RESERVED_SLUGS.has(slug)) throw new Error('SLUG_RESERVED');

    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true, slug: true, name: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    if (club.slug === slug) return { id: club.id, slug: club.slug, name: club.name }; // no-op

    try {
      // Isolation Serializable : sans contrainte DB entre clubs.slug et club_slug_aliases,
      // un ReadCommitted laisserait un createClub concurrent interposer un slug que
      // ce changeClubSlug lirait comme absent. Serializable détecte la dépendance de lecture.
      const updated = await serializableTx(async (tx) => {
        const current = await tx.club.findUnique({ where: { slug }, select: { id: true } });
        if (current) throw new Error('SLUG_TAKEN'); // slug actuel d'un autre club
        const alias = await tx.clubSlugAlias.findUnique({ where: { slug }, select: { clubId: true } });
        if (alias && alias.clubId !== clubId) throw new Error('SLUG_TAKEN'); // alias réservé par un autre club
        if (alias) await tx.clubSlugAlias.delete({ where: { slug } }); // swap-back : le club reprend son ancien alias
        await tx.clubSlugAlias.create({ data: { slug: club.slug, clubId } }); // l'ancien slug devient alias permanent
        return tx.club.update({ where: { id: clubId }, data: { slug }, select: { id: true, slug: true, name: true } });
      });
      // Le slug entre dans le calcul mis en cache (résolution club→dispos) ; clubId, lui, ne
      // change pas — même invariant que setClubStatus (audit superadmin §4.2).
      invalidateClubAvailability(clubId);
      return updated;
    } catch (err) {
      // Course concurrente : violation d'unicité (slug pris entre-temps, ou DEUX changements
      // simultanés du même club — le second échoue sur la PK alias). SLUG_TAKEN dans les deux cas.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new Error('SLUG_TAKEN');
      throw err;
    }
  }

  /**
   * Le compte derrière cette adresse, s'il existe — pour que le super-admin VÉRIFIE de qui il
   * s'agit avant de lui confier un club. Sans cette vérification, `attachExisting` reviendrait
   * à rattacher à l'aveugle : une faute de frappe donnerait le club à un homonyme.
   *
   * Ne renvoie que l'identité affichable (jamais l'e-mail, déjà connu de l'appelant, ni rien
   * d'autre du profil) : c'est un contrôle d'identité, pas une fiche joueur.
   */
  async findOwnerCandidate(email: string): Promise<OwnerCandidate> {
    const clean = (email ?? '').trim();
    if (!clean) return { found: false };
    const user = await prisma.user.findFirst({
      where: { email: { equals: clean, mode: 'insensitive' } },
      select: { id: true, firstName: true, lastName: true, deletedAt: true },
    });
    // Un compte supprimé est anonymisé (RGPD) : le nommer gérant ressusciterait une identité
    // vide. Il est donc « introuvable » ici, comme pour le rattachement.
    if (!user || user.deletedAt) return { found: false };
    return { found: true, id: user.id, firstName: user.firstName, lastName: user.lastName };
  }

  /**
   * Crée un club et lui donne un gérant OWNER (le super-admin n'est pas le gérant).
   *
   * Deux modes selon `owner.attachExisting` :
   * - absent  → crée le compte gérant (il ne doit pas exister : EMAIL_TAKEN sinon) ;
   * - `true`  → nomme gérant un compte EXISTANT, sans y toucher (ni mot de passe, ni identité).
   */
  async createClubWithOwner(params: CreateClubByPlatformParams) {
    const name = (params.club?.name ?? '').trim();
    const email = (params.owner?.email ?? '').trim();
    const password = params.owner?.password ?? '';
    const firstName = (params.owner?.firstName ?? '').trim();
    const lastName = (params.owner?.lastName ?? '').trim();
    const attach = params.owner?.attachExisting === true;
    if (!name || !email) throw new Error('VALIDATION_ERROR');
    // Identité et mot de passe ne sont exigés que si l'on CRÉE le compte : un compte rattaché
    // les porte déjà, et les redemander ferait ressaisir — donc diverger — ce qui existe.
    if (!attach) {
      if (!firstName || !lastName) throw new Error('VALIDATION_ERROR');
      if (typeof password !== 'string' || password.length < 8) throw new Error('VALIDATION_ERROR');
    }

    const slug = slugify(name);
    if (!slug) throw new Error('VALIDATION_ERROR');
    if (RESERVED_SLUGS.has(slug)) throw new Error('SLUG_RESERVED');

    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (!attach && existing) throw new Error('EMAIL_TAKEN');
    // Distinct d'EMAIL_TAKEN, et c'est le but : le super-admin a demandé un rattachement, il
    // doit savoir que l'adresse ne correspond à aucun compte utilisable plutôt que de croire
    // à un conflit.
    if (attach && (!existing || existing.deletedAt)) throw new Error('OWNER_NOT_FOUND');

    // SIRET optionnel côté superadmin (souverain) : format invalide bloque, mais un SIRET
    // introuvable/inactif à l'INSEE ne bloque JAMAIS (contrairement à club.service.createClub).
    const siret = (params.club?.siret ?? '').trim();
    let siretLegalName: string | null = null;
    let siretVerifiedAt: Date | null = null;
    if (siret) {
      if (!siretIsValidFormat(siret)) throw new Error('SIRET_INVALID');
      const check = await checkSiret(siret); // best-effort : le superadmin est souverain
      if (check) { siretVerifiedAt = new Date(); siretLegalName = check.legalName; }
    }

    // Aucun hachage à faire quand on rattache : on ne touche pas au mot de passe d'un compte
    // qui existe — le super-admin ouvrirait sinon un club en changeant celui d'un joueur.
    const hashed = attach ? null : await bcrypt.hash(password, 10);
    const geo = await geocodeAddress({ address: params.club.address, city: params.club.city });

    try {
      // Isolation Serializable : sans contrainte DB entre clubs.slug et club_slug_aliases,
      // un ReadCommitted laisserait un changeClubSlug concurrent interposer un alias que
      // ce createClubWithOwner lirait comme absent. Serializable détecte la dépendance de lecture.
      return await serializableTx(async (tx) => {
        // Un ancien alias d'un club reste réservé à vie : aucun nouveau club ne peut le revendiquer.
        // Vérification DANS la transaction pour éviter la race TOCTOU avec changeClubSlug.
        const reservedAlias = await tx.clubSlugAlias.findUnique({ where: { slug }, select: { slug: true } });
        if (reservedAlias) throw new Error('SLUG_TAKEN');

        // Rattachement : le compte existe, on le prend tel quel. Aucune écriture dessus — ni
        // mot de passe, ni prénom/nom : ce que le formulaire aurait pu porter est ignoré.
        const owner = attach
          ? { id: existing!.id, email: existing!.email, firstName: existing!.firstName, lastName: existing!.lastName }
          : await tx.user.create({ data: { email, password: hashed!, firstName, lastName } });
        const club = await tx.club.create({
          data: {
            slug, name,
            address: params.club.address?.trim() || '',
            city: params.club.city?.trim() || null,
            timezone: params.club.timezone || 'Europe/Paris',
            status: 'ACTIVE',
            // Même règle que le libre-service : un club neuf est en préparation, et c'est la
            // création qui pose `false` (le défaut de colonne vaut `true` pour ne pas éteindre
            // les clubs existants à la migration).
            sitePublished: false,
            ...(geo ? { latitude: geo.latitude, longitude: geo.longitude, region: geo.region, department: geo.department, departmentCode: geo.departmentCode, postalCode: geo.postalCode } : {}),
            ...(siret ? { siret, siretLegalName, ...(siretVerifiedAt ? { siretVerifiedAt } : {}) } : {}),
          },
        });
        await tx.clubMember.create({ data: { userId: owner.id, clubId: club.id, role: 'OWNER' } });
        // Ce chemin crée le compte du gérant SANS passer par l'inscription normale (pas de case
        // à cocher) : sans cette écriture, le compte existerait sans aucune preuve de consentement
        // (audit superadmin §4.1). CGV_SAAS en plus de CGU/PRIVACY car ce même geste crée aussi le club.
        //
        // ⚠️ Sur un compte RATTACHÉ, seul CGV_SAAS est écrit : CGU et PRIVACY ont été acceptées
        // à son inscription, et les réécrire ici fabriquerait une preuve de consentement qui
        // n'a jamais eu lieu. Seul le contrat SaaS du club est neuf.
        const documents = attach ? (['CGV_SAAS'] as const) : (['CGU', 'PRIVACY', 'CGV_SAAS'] as const);
        await tx.legalAcceptance.createMany({
          data: documents.map((document) => ({
            userId: owner.id, clubId: club.id, document, version: LEGAL_VERSIONS[document], context: 'platform_create',
          })),
        });
        if (params.club.sportKey) {
          // ⚠️ Une clé inconnue était IGNORÉE en silence : le club naissait sans aucun sport,
          // donc sans terrain possible et avec une page Réserver vide que rien n'expliquait.
          // Une faute de frappe (« Tennis », « padle ») ne doit pas produire un club mort-né.
          const sport = await tx.sport.findUnique({ where: { key: params.club.sportKey } });
          if (!sport) throw new Error('SPORT_NOT_FOUND');
          await tx.clubSport.create({ data: { clubId: club.id, sportId: sport.id } });
        }
        return {
          club,
          owner: { id: owner.id, email: owner.email, firstName: owner.firstName, lastName: owner.lastName },
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = (err.meta?.target as string[] | undefined) ?? [];
        if (target.includes('email')) throw new Error('EMAIL_TAKEN');
        throw new Error('SLUG_TAKEN');
      }
      throw err;
    }
  }
}
