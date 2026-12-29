// En-tête commun des routes admin (services, aides, gestion des erreurs), extrait de
// l'ancien `routes/admin.ts` le 2026-10-13.
import { FftRankingService } from '../../services/fftRanking/fftRanking.service';
import { ClubPageKind } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { ResourceService } from '../../services/reservation/resource.service';
import { ReservationService } from '../../services/reservation/reservation.service';
import { ClubService } from '../../services/club/club.service';
import { AnnouncementService } from '../../services/club/announcement.service';
import { SponsorService } from '../../services/club/sponsor.service';
import { TournamentService } from '../../services/tournament/tournament.service';
import { TournamentDrawService } from '../../services/tournamentDraw/tournamentDraw.service';
import { MessagingService } from '../../services/chat/messaging.service';
import { EventService } from '../../services/event/event.service';
import { CourtBlockService } from '../../services/reservation/courtBlock.service';
import { PackageService } from '../../services/caisse/package.service';
import { RefundService } from '../../services/caisse/refund.service';
import { AccountingService } from '../../services/caisse/accounting.service';
import { InsightsService } from '../../services/insights/insights.service';
import { CashSessionService } from '../../services/caisse/cashSession.service';
import { MemberStatsService } from '../../services/player/memberStats.service';
import { MemberNotesService } from '../../services/club/memberNotes.service';
import { ClubPageService } from '../../services/club/clubPage.service';
import { CoachService } from '../../services/lesson/coach.service';
import { BroadcastService } from '../../services/club/broadcast.service';
import { RatingService } from '../../services/rating/rating.service';
import { SubscriptionService } from '../../services/subscription/subscription.service';
import { EmailTemplateService } from '../../services/club/emailTemplate.service';
import { PresentationService } from '../../services/club/presentation.service';
import { PreRegistrationService } from '../../services/caisse/preRegistration.service';
import { OnboardingService } from '../../services/club/onboarding.service';
import { ModerationService } from '../../services/chat/moderation.service';
import { SupportService } from '../../services/platform/support.service';
import { PromotionService } from '../../services/caisse/promotion.service';
import { ADMIN_ERROR_STATUS } from '../../errors/statusTables/admin';
import { routeErrorHandler } from '../../errors/routeErrorHandler';


// mergeParams pour accéder à :clubId défini sur le point de montage.
export const resourceService = new ResourceService();
export const reservationService = new ReservationService();
export const clubService = new ClubService();
export const announcementService = new AnnouncementService();
export const sponsorService = new SponsorService();
export const tournamentService = new TournamentService();
export const tournamentDrawService = new TournamentDrawService();
export const messaging = new MessagingService();
export const eventService = new EventService();
export const courtBlockService = new CourtBlockService();
export const packageService = new PackageService();
export const refundService = new RefundService();
export const accountingService = new AccountingService();
export const insightsService = new InsightsService();
export const cashSessionService = new CashSessionService();
export const memberStatsService = new MemberStatsService();
export const memberNotesService = new MemberNotesService();
export const clubPageService = new ClubPageService();
export const coachService = new CoachService();
export const broadcastService = new BroadcastService();
export const ratingService = new RatingService();
export const subscriptionService = new SubscriptionService();
export const emailTemplateService = new EmailTemplateService();
export const presentationService = new PresentationService();
export const preRegistrations = new PreRegistrationService();
export const onboardingService = new OnboardingService();
export const moderationService = new ModerationService();
export const supportService = new SupportService();
export const promotionService = new PromotionService();
export const fftRanking = new FftRankingService();

export const PAGE_KINDS = new Set<ClubPageKind>(['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE', 'OFFRES']);

// Upload du logo partenaire en mémoire (2 Mo max) ; mêmes formats que l'avatar.



export function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

/**
 * Résout le `memberUserId` d'une association joueur↔réservation : soit fourni directement,
 * soit à créer à la volée (`body.newMember`) — évite au client 2 appels réseau séquentiels
 * (créer le membre PUIS l'associer) en les fusionnant côté serveur en un seul aller-retour.
 */
export async function resolveMemberUserId(clubId: string, body: Record<string, unknown>): Promise<{
  memberUserId: string;
  createdMember: { userId: string; tempPassword: string | null; existed: boolean } | null;
}> {
  const direct = asString(body.memberUserId);
  if (direct) return { memberUserId: direct, createdMember: null };
  const nm = body.newMember as { firstName?: unknown; lastName?: unknown; email?: unknown; phone?: unknown; sex?: unknown } | undefined;
  if (nm && typeof nm === 'object') {
    // ⚠️ `sex` doit être RELAYÉ ici aussi : c'est ce chemin fusionné (créer + associer en un
    // aller-retour) qu'emprunte la Caisse, pas `POST /members/create`. Oublié là, le sexe saisi
    // au comptoir serait perdu en silence — le formulaire l'aurait demandé pour rien.
    const sex = asString(nm.sex);
    const created = await clubService.createMember(clubId, {
      firstName: asString(nm.firstName), lastName: asString(nm.lastName),
      email: asString(nm.email), phone: asString(nm.phone) || undefined,
      sex: sex === 'MALE' || sex === 'FEMALE' ? sex : null,
    });
    return { memberUserId: created.userId, createdMember: created };
  }
  return { memberUserId: '', createdMember: null };
}

export async function assertLevelSystem(clubId: string): Promise<void> {
  const c = await prisma.club.findUnique({ where: { id: clubId }, select: { levelSystemEnabled: true } });
  if (!c || !c.levelSystemEnabled) throw new Error('LEVEL_SYSTEM_DISABLED');
}

// Le niveau étant GLOBAL, on borne les actions admin aux membres DU club appelant
// (sinon un ADMIN pourrait corriger le niveau global d'un non-membre).
export async function assertClubMember(userId: string, clubId: string): Promise<void> {
  const m = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } }, select: { id: true } });
  if (!m) throw new Error('MEMBER_NOT_FOUND');
}

export const handleError = routeErrorHandler(ADMIN_ERROR_STATUS);

export const STATUSES = ['PENDING', 'CONFIRMED', 'CANCELLED'] as const;
export const RESERVATION_TYPES = ['COURT', 'COACHING', 'TOURNAMENT', 'EVENT'] as const;

// Toutes les routes admin : auth puis appartenance au club.
// Lot 1 : tout membre (OWNER/ADMIN/STAFF) a accès au back-office.
// Lot 2 : permissions fines (ex. STAFF en lecture seule sur le branding).
