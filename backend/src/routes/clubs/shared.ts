// En-tête commun des routes /api/clubs (services, aides, gestion des erreurs), extrait de
// l'ancien `routes/clubs.ts` le 2026-10-13.
import { ClubPageKind } from '@prisma/client';
import { ClubService } from '../../services/club/club.service';
import { ClubPageService } from '../../services/club/clubPage.service';
import { AvailabilityService } from '../../services/reservation/availability.service';
import { AnnouncementService } from '../../services/club/announcement.service';
import { SponsorService } from '../../services/club/sponsor.service';
import { ResourceService } from '../../services/reservation/resource.service';
import { TournamentService } from '../../services/tournament/tournament.service';
import { TournamentDrawService } from '../../services/tournamentDraw/tournamentDraw.service';
import { MessagingService } from '../../services/chat/messaging.service';
import { EventService } from '../../services/event/event.service';
import { PackageService } from '../../services/caisse/package.service';
import { SubscriptionService } from '../../services/subscription/subscription.service';
import multer from 'multer';
import { OpenMatchService } from '../../services/match/openMatch.service';
import { OpenMatchChatService } from '../../services/chat/openMatchChat.service';
import { ModerationService } from '../../services/chat/moderation.service';
import { FollowService } from '../../services/social/follow.service';
import { FriendshipService } from '../../services/social/friendship.service';
import { SocialHubService } from '../../services/social/socialHub.service';
import { ReservationService } from '../../services/reservation/reservation.service';
import { PaymentMethodService } from '../../services/caisse/paymentMethod.service';
import { PresentationService } from '../../services/club/presentation.service';
import { PreRegistrationService } from '../../services/caisse/preRegistration.service';
import { OfferService } from '../../services/caisse/offer.service';
import { MatchAlertService } from '../../services/alert/matchAlert.service';
import { SlotAlertService } from '../../services/alert/slotAlert.service';
import { PaymentHistoryService } from '../../services/caisse/paymentHistory.service';
import { CLUBS_ERROR_STATUS } from '../../errors/statusTables/clubs';
import { routeErrorHandler } from '../../errors/routeErrorHandler';


export const clubService = new ClubService();
export const clubPageService = new ClubPageService();
export const availabilityService = new AvailabilityService();
export const resourceService = new ResourceService();
// Backstop anti-scraping/anti-flood sur la route publique la plus martelée (rush de
// minuit). Généreux par design : CGNAT mobile (Orange/SFR/Bouygues/Free) peut faire
// partager une même IP publique par des dizaines de joueurs distincts en simultané ;
// la 2s de micro-cache (availabilityCache) protège déjà la base sur un hit.
export const AVAILABILITY_RATE_LIMIT_MAX = 240;
export const AVAILABILITY_RATE_LIMIT_WINDOW_SEC = 60;

export const PAGE_KINDS = new Set<ClubPageKind>(['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE', 'OFFRES']);
export const announcementService = new AnnouncementService();
export const sponsorService = new SponsorService();
export const tournamentService = new TournamentService();
export const tournamentDrawService = new TournamentDrawService();
export const messaging = new MessagingService();
export const eventService = new EventService();
export const packageService = new PackageService();
export const openMatchService = new OpenMatchService();
export const openMatchChatService = new OpenMatchChatService();
export const moderationService = new ModerationService();
export const reservationService = new ReservationService();
export const subscriptionService = new SubscriptionService();
export const paymentMethodService = new PaymentMethodService();
export const paymentHistoryService = new PaymentHistoryService();
export const followService = new FollowService();
export const friendshipService = new FriendshipService();
export const socialHubService = new SocialHubService();
export const presentationService = new PresentationService();
export const preRegistrations = new PreRegistrationService();
export const offerService = new OfferService();
export const matchAlertService = new MatchAlertService();
export const slotAlertService = new SlotAlertService();
// Groupe de chat post-clôture (tournoi/event) — mêmes réglages que /api/conversations/:id/images.
export const groupChatImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
// Chat d'une partie ouverte — mêmes réglages.
export const openMatchChatImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export const handleError = routeErrorHandler(CLUBS_ERROR_STATUS);

export function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}
