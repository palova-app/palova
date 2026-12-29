import crypto from 'crypto';
import { ClubPageKind, ClubPageSource } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { buildPlayerHelp, PLAYER_HELP, PlayerHelpContext } from '../../content/playerHelp';
import { renderClubPageTemplate, renderHostingFallback, TEMPLATE_CLUB_SELECT } from '../../content/clubPageTemplates';
import { clubLegalComplete } from './legalSocle';

/** État d'une réponse du socle vue du back-office. */
export type SocleAdminState = 'PALOVA' | 'CLUB' | 'MASQUEE' | 'A_REMPLIR';

/**
 * Pages de contenu éditable d'un club (CGV, mentions légales, confidentialité, offres)
 * + FAQ (socle Palova interpolé fusionné aux items propres du club).
 */
export class ClubPageService {
  /** Types de pages LÉGALES : toujours opposables, jamais de 404 (repli sur le modèle Palova). */
  private static readonly LEGAL_KINDS: ClubPageKind[] = ['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE'];

  /** Club actif scopé par slug (lecture publique). */
  private async activeClubBySlug<T>(slug: string, select: T) {
    const club = await prisma.club.findUnique({ where: { slug }, select: select as object });
    if (!club || (club as { status?: string }).status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    return club as unknown as { id: string } & Record<string, unknown>;
  }

  // --- Pages : lecture publique ---

  /** Contenu publié d'une page ; pages LÉGALES : repli permanent sur le modèle Palova
   *  rendu avec les coordonnées du club (un site club a TOUJOURS des pages opposables).
   *  OFFRES (commercial) garde son 404.
   *  Lecture directe (comme `renderTemplate`, sans passer par `activeClubBySlug`) : le select
   *  passé en LITTÉRAL à `findUnique` laisse Prisma inférer un type précis, donc `club` satisfait
   *  `TemplateClubContext` structurellement — aucun cast nécessaire pour `renderClubPageTemplate`. */
  async getPublicPage(slug: string, kind: ClubPageKind) {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { id: true, status: true, ...TEMPLATE_CLUB_SELECT },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const page = await prisma.clubPage.findFirst({
      where: { clubId: club.id, kind, published: true },
      select: { kind: true, bodyMarkdown: true, updatedAt: true },
    });
    if (page) return { kind: page.kind, bodyMarkdown: page.bodyMarkdown, updatedAt: page.updatedAt, isFallback: false };
    if (!ClubPageService.LEGAL_KINDS.includes(kind)) throw new Error('PAGE_NOT_FOUND');
    const body = clubLegalComplete(club) ? renderClubPageTemplate(kind, club) : renderHostingFallback(kind);
    return { kind, bodyMarkdown: body, updatedAt: null, isFallback: true };
  }

  /** Résout (et matérialise si besoin) la révision de la page légale RÉELLEMENT visible au
   *  moment de l'appel — page publiée du club, ou repli sur le modèle Palova rendu avec ses
   *  coordonnées. Dédupliquée par hash de contenu : republier la même page ne crée pas une
   *  nouvelle ligne. Utilisée pour tracer EXACTEMENT ce qu'un client a accepté (cgvRevisionId),
   *  indépendamment des modifications ultérieures du club. */
  async resolveLegalRevision(clubId: string, kind: ClubPageKind, createdById?: string): Promise<string> {
    const page = await prisma.clubPage.findFirst({
      where: { clubId, kind, published: true },
      select: { bodyMarkdown: true, source: true },
    });
    let bodyMarkdown: string;
    let source: ClubPageSource;
    if (page) {
      bodyMarkdown = page.bodyMarkdown;
      source = page.source;
    } else {
      const club = await prisma.club.findUnique({ where: { id: clubId }, select: TEMPLATE_CLUB_SELECT });
      if (!club) throw new Error('CLUB_NOT_FOUND');
      bodyMarkdown = renderClubPageTemplate(kind, club);
      source = 'TEMPLATE';
    }
    const contentHash = crypto.createHash('sha256').update(bodyMarkdown).digest('hex');
    const revision = await prisma.clubPageRevision.upsert({
      where: { clubId_kind_contentHash: { clubId, kind, contentHash } },
      update: {},
      create: { clubId, kind, bodyMarkdown, source, contentHash, createdById: createdById ?? null },
    });
    return revision.id;
  }

  // --- FAQ : lecture publique (socle + items du club) ---

  /** Champs du club nécessaires pour construire le contexte d'aide joueur. Partagé par la
   *  lecture publique (getPublicFaq) et le back-office (listSocleForAdmin) : un contexte
   *  calculé deux fois finirait par diverger. */
  private static readonly HELP_CONTEXT_SELECT = {
    id: true, name: true, slug: true, timezone: true,
    publicBookingDays: true, memberBookingDays: true,
    bookingReleaseMode: true, publicReleaseHour: true, memberReleaseHour: true,
    bookingQuotas: true, offPeakHours: true,
    cancellationCutoffHours: true, playerChangeCutoffHours: true, refundOnCancelWithinCutoff: true,
    requireOnlinePayment: true, stripeAccountStatus: true,
    levelSystemEnabled: true,
    legalEmail: true, legalPhone: true, contactEmail: true, contactPhone: true, openingHoursText: true,
    clubSports: { select: { durationsMin: true, sport: { select: { key: true, name: true } } } },
  } as const;

  /** Mappe un club (HELP_CONTEXT_SELECT) + les 4 faits dérivés vers le contexte d'aide
   *  joueur. PUR : aucune I/O — les conditions du socle ne font jamais de requête. */
  private toHelpContext(
    club: { [K in keyof typeof ClubPageService.HELP_CONTEXT_SELECT]: unknown },
    facts: { sellsPackages: boolean; sellsSubscriptions: boolean; hasLessons: boolean; hasEvents: boolean },
    clubAnswered: Set<string>,
  ): PlayerHelpContext {
    const c = club as unknown as {
      name: string; slug: string; timezone: string;
      publicBookingDays: number; memberBookingDays: number;
      bookingReleaseMode: PlayerHelpContext['bookingReleaseMode'];
      publicReleaseHour: number; memberReleaseHour: number;
      bookingQuotas: unknown; offPeakHours: unknown;
      cancellationCutoffHours: number; playerChangeCutoffHours: number; refundOnCancelWithinCutoff: boolean;
      requireOnlinePayment: boolean; stripeAccountStatus: string;
      levelSystemEnabled: boolean;
      legalEmail: string | null; legalPhone: string | null;
      contactEmail: string | null; contactPhone: string | null; openingHoursText: string | null;
      clubSports: { durationsMin: number[]; sport: { key: string; name: string } }[];
    };
    return {
      name: c.name, slug: c.slug, timezone: c.timezone,
      publicBookingDays: c.publicBookingDays, memberBookingDays: c.memberBookingDays,
      bookingReleaseMode: c.bookingReleaseMode,
      publicReleaseHour: c.publicReleaseHour, memberReleaseHour: c.memberReleaseHour,
      cancellationCutoffHours: c.cancellationCutoffHours,
      playerChangeCutoffHours: c.playerChangeCutoffHours,
      refundOnCancelWithinCutoff: c.refundOnCancelWithinCutoff,
      requireOnlinePayment: c.requireOnlinePayment,
      onlinePaymentActive: c.stripeAccountStatus === 'ACTIVE',
      levelSystemEnabled: c.levelSystemEnabled,
      quotas: c.bookingQuotas as PlayerHelpContext['quotas'],
      offPeak: c.offPeakHours as PlayerHelpContext['offPeak'],
      sports: c.clubSports.map((cs) => ({ key: cs.sport.key, name: cs.sport.name, durations: cs.durationsMin })),
      sellsPackages: facts.sellsPackages, sellsSubscriptions: facts.sellsSubscriptions,
      hasLessons: facts.hasLessons, hasEvents: facts.hasEvents,
      legalEmail: c.legalEmail, legalPhone: c.legalPhone,
      contactEmail: c.contactEmail, contactPhone: c.contactPhone, openingHoursText: c.openingHoursText,
      clubAnswered,
    };
  }

  /** Les 4 comptages qui conditionnent des rubriques entières (carnets, abonnements,
   *  cours, events). Toujours groupés : jamais un comptage de plus par entrée d'aide. */
  private async loadHelpFacts(clubId: string) {
    const [packages, plans, coaches, events] = await Promise.all([
      prisma.packageTemplate.count({ where: { clubId, isActive: true } }),
      prisma.subscriptionPlan.count({ where: { clubId, isActive: true } }),
      prisma.coach.count({ where: { clubId, isActive: true } }),
      prisma.clubEvent.count({ where: { clubId, status: 'PUBLISHED', startTime: { gte: new Date() } } }),
    ]);
    return { sellsPackages: packages > 0, sellsSubscriptions: plans > 0, hasLessons: coaches > 0, hasEvents: events > 0 };
  }

  /** Contexte d'aide joueur pour un club, par id — utilisé côté back-office (le chemin
   *  public, par slug, reste dans getPublicFaq pour ne faire qu'UNE requête club). */
  private async loadHelpContext(clubId: string, clubAnswered: Set<string> = new Set()): Promise<PlayerHelpContext> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: ClubPageService.HELP_CONTEXT_SELECT });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const facts = await this.loadHelpFacts(clubId);
    return this.toHelpContext(club, facts, clubAnswered);
  }

  async getPublicFaq(slug: string) {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { status: true, ...ClubPageService.HELP_CONTEXT_SELECT },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const clubId = club.id;
    // Toutes les lignes du club, PAS filtrées sur published : une surcharge masquante
    // (published=false) doit être lue pour retirer sa réponse du socle, pas juste ignorée.
    const [facts, items] = await Promise.all([
      this.loadHelpFacts(clubId),
      prisma.clubFaqItem.findMany({
        where: { clubId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, question: true, answerMarkdown: true, category: true, published: true, socleId: true },
      }),
    ]);

    const overrides = new Map(items.filter((i) => i.socleId).map((i) => [i.socleId as string, i]));
    // Les entrées « à remplir » (clubAnswered) ne sortent qu'avec une surcharge PUBLIÉE
    // et non vide — sinon une question sans réponse resterait affichée côté joueur.
    const answered = new Set(
      [...overrides.entries()].filter(([, i]) => i.published && i.answerMarkdown.trim()).map(([id]) => id),
    );

    const ctx = this.toHelpContext(club, facts, answered);
    const socle = buildPlayerHelp(ctx)
      .filter((e) => overrides.get(e.id)?.published !== false)
      .map((e) => {
        const o = overrides.get(e.id);
        // ⚠️ La QUESTION reste celle du socle : le club ne réécrit que la réponse.
        return o && o.answerMarkdown.trim() ? { ...e, answer: o.answerMarkdown } : e;
      });

    const custom = items
      .filter((i) => !i.socleId && i.published)
      .map((i) => ({ id: i.id, category: i.category, question: i.question, answer: i.answerMarkdown }));
    return { socle, custom };
  }

  // --- FAQ : surcharge du socle (back-office) ---

  /** Les réponses du socle applicables à ce club, avec leur état de surcharge. */
  async listSocleForAdmin(clubId: string): Promise<{ id: string; category: string; question: string; answer: string; state: SocleAdminState }[]> {
    const items = await prisma.clubFaqItem.findMany({
      where: { clubId, socleId: { not: null } },
      select: { socleId: true, answerMarkdown: true, published: true },
    });
    const overrides = new Map(items.map((i) => [i.socleId as string, i]));
    // Toutes les entrées applicables, y compris celles « à remplir » encore sans réponse :
    // le back-office doit justement les proposer. D'où le contexte forcé à « toutes répondues ».
    const ctx = await this.loadHelpContext(clubId, new Set(PLAYER_HELP.map((e) => e.id)));
    const all = buildPlayerHelp(ctx);
    return all.map((e) => {
      const o = overrides.get(e.id);
      const suggested = PLAYER_HELP.find((x) => x.id === e.id)?.clubAnswered === true;
      const state: SocleAdminState =
        o && !o.published ? 'MASQUEE'
        : o && o.answerMarkdown.trim() ? 'CLUB'
        : suggested ? 'A_REMPLIR'
        : 'PALOVA';
      return { id: e.id, category: e.category, question: e.question, state,
               answer: state === 'CLUB' ? o!.answerMarkdown : e.answer };
    });
  }

  /** Crée ou met à jour la surcharge d'une réponse du socle. `socleId` DOIT exister
   *  dans PLAYER_HELP — sinon une faute de frappe créerait une ligne orpheline invisible. */
  async upsertSocleOverride(
    clubId: string, socleId: string,
    params: { answerMarkdown?: string; published?: boolean },
  ) {
    const entry = PLAYER_HELP.find((e) => e.id === socleId);
    if (!entry) throw new Error('VALIDATION_ERROR');
    const ctx = await this.loadHelpContext(clubId);
    const data = {
      // `question` n'est jamais servie (la question vient du socle) : on la stocke telle
      // qu'elle est au moment de l'écriture, pour que la ligne reste lisible en base.
      question: entry.question(ctx),
      category: entry.category,
      ...(params.answerMarkdown !== undefined ? { answerMarkdown: params.answerMarkdown.trim() } : {}),
      ...(params.published !== undefined ? { published: params.published } : {}),
    };
    return prisma.clubFaqItem.upsert({
      where: { clubId_socleId: { clubId, socleId } },
      create: { clubId, socleId, answerMarkdown: '', published: true, sortOrder: 0, ...data },
      update: data,
    });
  }

  /** Supprime la surcharge : la réponse de Palova reprend sa place. */
  async clearSocleOverride(clubId: string, socleId: string) {
    await prisma.clubFaqItem.deleteMany({ where: { clubId, socleId } });
    return { ok: true };
  }

  // --- Pages : back-office ---

  /** Toutes les pages existantes du club (les 4 types sont gérés côté front, gaps compris). */
  async listAdminPages(clubId: string) {
    const pages = await prisma.clubPage.findMany({
      where: { clubId },
      select: { kind: true, bodyMarkdown: true, published: true, source: true, updatedAt: true },
    });
    return pages;
  }

  /** Crée ou met à jour une page (toujours marquée CUSTOM car éditée par le club). Publication
   *  d'un type LÉGAL → matérialise sa révision en tâche de fond, best-effort (jamais bloquant :
   *  un échec ici n'empêche pas la publication, la révision se matérialisera de toute façon
   *  paresseusement au prochain achat via resolveLegalRevision). */
  async upsertPage(clubId: string, kind: ClubPageKind, params: { bodyMarkdown: string; published?: boolean }, actorUserId?: string) {
    const body = (params.bodyMarkdown ?? '').toString();
    if (!body.trim()) throw new Error('VALIDATION_ERROR');
    const page = await prisma.clubPage.upsert({
      where: { clubId_kind: { clubId, kind } },
      create: { clubId, kind, bodyMarkdown: body, published: params.published ?? false, source: 'CUSTOM' },
      update: {
        bodyMarkdown: body, source: 'CUSTOM',
        ...(params.published !== undefined ? { published: params.published } : {}),
      },
    });
    if (ClubPageService.LEGAL_KINDS.includes(kind) && page.published) {
      this.resolveLegalRevision(clubId, kind, actorUserId)
        .catch((err) => console.error('[clubPage] resolveLegalRevision échouée', (err as Error).message));
    }
    return page;
  }

  /** Modèle Palova pré-rempli pour un type de page (pour pré-remplir / réinitialiser l'éditeur). */
  async renderTemplate(clubId: string, kind: ClubPageKind): Promise<string> {
    const club = await prisma.club.findUnique({
      where: { id: clubId },
      select: TEMPLATE_CLUB_SELECT,
    });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    return renderClubPageTemplate(kind, club);
  }

  // --- FAQ : back-office ---

  async listAdminFaq(clubId: string) {
    return prisma.clubFaqItem.findMany({
      where: { clubId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, question: true, answerMarkdown: true, category: true, sortOrder: true, published: true },
    });
  }

  async createFaqItem(clubId: string, params: { question: string; answerMarkdown: string; category?: string }) {
    const question = (params.question ?? '').trim();
    const answerMarkdown = (params.answerMarkdown ?? '').trim();
    if (!question || !answerMarkdown) throw new Error('VALIDATION_ERROR');
    const last = await prisma.clubFaqItem.findFirst({
      where: { clubId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true },
    });
    const sortOrder = (last?.sortOrder ?? -1) + 1;
    return prisma.clubFaqItem.create({
      data: { clubId, question, answerMarkdown, category: params.category?.trim() || null, sortOrder },
    });
  }

  async updateFaqItem(
    id: string, clubId: string,
    params: { question?: string; answerMarkdown?: string; category?: string | null; published?: boolean },
  ) {
    const existing = await prisma.clubFaqItem.findUnique({ where: { id }, select: { clubId: true } });
    if (!existing || existing.clubId !== clubId) throw new Error('FAQ_ITEM_NOT_FOUND');
    const data: Record<string, unknown> = {};
    if (params.question !== undefined) {
      const q = params.question.trim();
      if (!q) throw new Error('VALIDATION_ERROR');
      data.question = q;
    }
    if (params.answerMarkdown !== undefined) {
      const a = params.answerMarkdown.trim();
      if (!a) throw new Error('VALIDATION_ERROR');
      data.answerMarkdown = a;
    }
    if (params.category !== undefined) data.category = params.category?.toString().trim() || null;
    if (params.published !== undefined) data.published = params.published;
    return prisma.clubFaqItem.update({ where: { id }, data });
  }

  async deleteFaqItem(id: string, clubId: string) {
    const existing = await prisma.clubFaqItem.findUnique({ where: { id }, select: { clubId: true } });
    if (!existing || existing.clubId !== clubId) throw new Error('FAQ_ITEM_NOT_FOUND');
    await prisma.clubFaqItem.delete({ where: { id } });
  }

  /** Réordonne les items du club : sortOrder = position dans orderedIds (scopé club). */
  async reorderFaq(clubId: string, orderedIds: string[]) {
    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.clubFaqItem.updateMany({ where: { id, clubId }, data: { sortOrder: index } }),
      ),
    );
  }
}
