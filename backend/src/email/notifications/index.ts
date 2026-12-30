// Notifications (email, cloche, push), découpées par domaine le 2026-10-13. Cet index
// ré-exporte exactement l'API de l'ancien `email/notifications.ts` : les appelants n'ont
// pas changé. Une notification nouvelle se range dans le fichier de son domaine.
export { notifyAccessCode } from './access';
export { notifyDirectMessage, notifyGroupChatMessage, notifyOpenMatchChatMessage } from './chat';
export { notifyLessonCancellation, notifyLessonEnrollment, notifyLessonPromotion } from './lesson';
export { notifyLevelChanged, notifyMatchCorrected, notifyMatchNoAgreement, notifyMatchPendingConfirmation, notifyMatchReminder, notifyMatchResultPrompt, notifyNewMatchComment } from './match';
export { notifyMatchPartnersInvited, notifyOpenMatchAdded, notifyOpenMatchJoin, notifyOpenMatchLeft, notifyOpenMatchProposed, notifyOpenMatchRemoved } from './openMatch';
export { notifyPreRegistrationCreated, notifyPreRegistrationDecided } from './preRegistration';
export { notifyActivityCancelledByClub, notifyNoShowCharged, notifyReservationCancelled, notifyReservationConfirmed, notifyReservationMemberAssigned, notifyReservationRefunded, notifyReservationReminder, notifyReservationRescheduled } from './reservation';
export { EMAIL_CLUB_SELECT, MATCH_SPORT_SELECT, levelRangeLabel, placesPhrase, refActivite, reservationUrl, terrainLabel, typeActivite } from './shared';
export { notifyFriendAccepted, notifyFriendRequest, notifyLevelAdjusted, notifyNewFollower, notifyStatsAccessRequested } from './social';
export { notifySubscriptionRenewalNotice } from './subscription';
export { notifyEventCancellation, notifyEventDeadlineReminder, notifyEventPromotion, notifyEventRegistration, notifyEventUpcomingReminder, notifyTournamentCancellation, notifyTournamentConvocations, notifyParticipationRequest, notifyParticipationDeclined, notifyTournamentDeadlineReminder, notifyTournamentMoved, notifyTournamentPromotion, notifyTournamentRegistration, notifyTournamentReplacement, notifyTournamentUpcomingReminder } from './tournamentsEvents';
