// Appels de l'API — tournaments. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import type { ScoreFormatKey } from '../tournament/scoreFormat';
import type { TournoiPaletteKey } from '../tournament/tournamentPalette';
import { BASE_URL, authHeader, request } from './client';
import { RegistrationPaymentInfo, Tournament, TournamentDetail, TournamentRegistrationRecord, TournamentParticipant, ConversationSummary, AdminRegistration, AdminTournamentDetail, CreateTournamentBody, UpdateTournamentBody, RefereeContact, RefereeContactSettings, RefereeRegistrationRow, RefereeTournamentRow, RefereeDefaults, DrawVisibilityPatch, ConvocationPlanBody, ConvocationsView, MarkTablePresence, MarkTableLogEntry, MarkTableView, MarkTableSide, DrawMode, DrawWeightInput, RegistrationImportPayload, RegistrationImportResult, TournamentDraw, PublicTournamentDraw, MyTournamentDraw, CourtBlockResult, CourtBlockView, CourtBlockBody, CourtBlockHost, CourtBlockSeriesResult } from './types';

export const tournamentsApi = {
  // --- Tournois (public + joueur) ---
  getClubTournaments: (slug: string) => request<Tournament[]>(`/api/clubs/${slug}/tournaments`),

  getTournament: (id: string) => request<TournamentDetail>(`/api/tournaments/${id}`),

  // Jeton facultatif : quand le J/A cache les paires jusqu'au jour J, le lecteur connecté garde la sienne.
  getTournamentParticipants: (id: string, token?: string | null) => request<TournamentParticipant[]>(`/api/tournaments/${id}/participants`, {}, token ?? undefined),

  /** Tableau public (fiche tournoi + écran TV) — 404 DRAW_NOT_AVAILABLE tant que le tableau n'est pas lancé. */
  getTournamentDraw: (id: string) => request<PublicTournamentDraw>(`/api/tournaments/${id}/draw`),

  /** « Mon match » — 403 NOT_REGISTERED si le lecteur n'a pas de binôme confirmé, 404 tant que le tableau n'est pas lancé. */
  getMyTournamentDraw: (id: string, token: string) =>
    request<MyTournamentDraw>(`/api/tournaments/${id}/my-draw`, {}, token),

  registerTournament: (id: string, partnerUserId: string, token: string) =>
    request<{ registration: TournamentRegistrationRecord; payment: RegistrationPaymentInfo }>(`/api/tournaments/${id}/register`, { method: 'POST', body: JSON.stringify({ partnerUserId }) }, token),

  changeTournamentPartner: (id: string, partnerUserId: string, token: string) =>
    request<TournamentRegistrationRecord>(`/api/tournaments/${id}/registration`, { method: 'PATCH', body: JSON.stringify({ partnerUserId }) }, token),

  answerTournamentParticipation: (id: string, answer: 'CONFIRMED' | 'DECLINED', token: string) =>
    request<{ answer: 'CONFIRMED' | 'DECLINED' }>(`/api/tournaments/${id}/participation`, { method: 'POST', body: JSON.stringify({ answer }) }, token),

  cancelTournamentRegistration: (id: string, token: string) =>
    request<TournamentRegistrationRecord>(`/api/tournaments/${id}/registration`, { method: 'DELETE' }, token),

  // --- Tournois (back-office club) ---
  adminGetTournaments: (clubId: string, token: string) =>
    request<Tournament[]>(`/api/clubs/${clubId}/admin/tournaments`, {}, token),

  adminGetTournament: (clubId: string, id: string, token: string) =>
    request<AdminTournamentDetail>(`/api/clubs/${clubId}/admin/tournaments/${id}`, {}, token),

  adminCreateTournament: (clubId: string, body: CreateTournamentBody, token: string) =>
    request<Tournament>(`/api/clubs/${clubId}/admin/tournaments`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminUpdateTournament: (clubId: string, id: string, body: UpdateTournamentBody, token: string) =>
    request<Tournament>(`/api/clubs/${clubId}/admin/tournaments/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  adminDeleteTournament: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/tournaments/${id}`, { method: 'DELETE' }, token),

  adminPromoteRegistration: (clubId: string, tournamentId: string, regId: string, token: string) =>
    request<AdminRegistration>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/${regId}`, { method: 'PATCH' }, token),

  adminRemoveRegistration: (clubId: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/${regId}`, { method: 'DELETE' }, token),

  // --- Terrains bloqués par une épreuve (tournoi ou animation) ---
  // ⚠️ `host` est le segment d'URL : une seule paire de fonctions pour les deux épreuves,
  // jamais quatre — deux jeux dériveraient.
  adminGetCourtBlocks: (clubId: string, host: CourtBlockHost, id: string, token: string) =>
    request<CourtBlockView>(`/api/clubs/${clubId}/admin/${host}/${id}/courts`, {}, token),

  adminSetCourtBlocks: (clubId: string, host: CourtBlockHost, id: string, body: CourtBlockBody, token: string) =>
    request<CourtBlockResult>(`/api/clubs/${clubId}/admin/${host}/${id}/courts`,
      { method: 'PUT', body: JSON.stringify(body) }, token),

  adminReleaseCourtBlocks: (clubId: string, host: CourtBlockHost, id: string, token: string) =>
    request<{ released: number }>(`/api/clubs/${clubId}/admin/${host}/${id}/courts`, { method: 'DELETE' }, token),

  adminFreeCourtConflicts: (clubId: string, host: CourtBlockHost, id: string, reservationIds: string[], body: CourtBlockBody, token: string) =>
    request<CourtBlockResult>(`/api/clubs/${clubId}/admin/${host}/${id}/courts/free-conflicts`,
      { method: 'POST', body: JSON.stringify({ ...body, reservationIds }) }, token),

  adminSetSeriesCourtBlocks: (clubId: string, eventSeriesId: string, body: CourtBlockBody, token: string) =>
    request<CourtBlockSeriesResult>(`/api/clubs/${clubId}/admin/event-series/${eventSeriesId}/courts`,
      { method: 'PUT', body: JSON.stringify(body) }, token),

  // --- Table de marque (staff) ---
  adminGetMarkTable: (clubId: string, tournamentId: string, token: string) =>
    request<MarkTableView>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/mark-table`, {}, token),
  adminGetMarkTableLog: (clubId: string, tournamentId: string, token: string) =>
    request<MarkTableLogEntry[]>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/mark-table/log`, {}, token),
  adminSetPresence: (clubId: string, tournamentId: string, regId: string, side: MarkTableSide, presence: MarkTablePresence, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/${regId}/presence`, { method: 'POST', body: JSON.stringify({ side, presence }) }, token),
  adminForfeit: (clubId: string, tournamentId: string, regId: string, side: MarkTableSide, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/${regId}/forfeit`, { method: 'POST', body: JSON.stringify({ side }) }, token),
  adminReplacePlayer: (clubId: string, tournamentId: string, regId: string, side: MarkTableSide, newUserId: string, token: string, releaseWaitlistedRegId: string | null = null) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/${regId}/replace`, { method: 'POST', body: JSON.stringify({ side, newUserId, releaseWaitlistedRegId }) }, token),
  adminAddToBench: (clubId: string, tournamentId: string, userId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/bench`, { method: 'POST', body: JSON.stringify({ userId }) }, token),
  adminRemoveFromBench: (clubId: string, tournamentId: string, userId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/bench/${userId}`, { method: 'DELETE' }, token),
  adminPairFromBench: (clubId: string, tournamentId: string, userAId: string, userBId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/bench/pair`, { method: 'POST', body: JSON.stringify({ userAId, userBId }) }, token),
  adminAddLateRegistration: (clubId: string, tournamentId: string, captainUserId: string, partnerUserId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations`, { method: 'POST', body: JSON.stringify({ captainUserId, partnerUserId }) }, token),
  adminMarkTablePromote: (clubId: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/mark-table/registrations/${regId}/promote`, { method: 'POST' }, token),
  adminMarkTableRemove: (clubId: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/mark-table/registrations/${regId}`, { method: 'DELETE' }, token),
  adminMarkTableContact: (clubId: string, tournamentId: string, userId: string, token: string) =>
    request<ConversationSummary>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/mark-table/contact`, { method: 'POST', body: JSON.stringify({ userId }) }, token),

  // --- Tableaux TMC (staff) ---
  adminGetDraw: (clubId: string, tournamentId: string, token: string) =>
    request<TournamentDraw>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw`, {}, token),
  adminUpdateDrawWeights: (clubId: string, tournamentId: string, weights: DrawWeightInput[], token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/weights`, { method: 'PATCH', body: JSON.stringify({ weights }) }, token),
  adminImportRegistrations: (clubId: string, tournamentId: string, rows: RegistrationImportPayload[], token: string) =>
    request<RegistrationImportResult>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/registrations/import`, { method: 'POST', body: JSON.stringify({ rows }) }, token),
  /** `seedCount` omis = nombre de têtes de série de la règle fédérale. */
  adminComposeDraw: (clubId: string, tournamentId: string, mode: DrawMode, token: string, seedCount?: number | null) =>
    request<TournamentDraw>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/compose`, { method: 'POST', body: JSON.stringify({ mode, seedCount }) }, token),
  adminSwapDrawSlots: (clubId: string, tournamentId: string, a: { matchId: string; slot: 1 | 2 }, b: { matchId: string; slot: 1 | 2 }, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/swap`, { method: 'POST', body: JSON.stringify({ a, b }) }, token),
  adminStartDraw: (clubId: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/start`, { method: 'POST' }, token),
  adminDiscardDraw: (clubId: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw`, { method: 'DELETE' }, token),
  adminResetDraw: (clubId: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/reset`, { method: 'POST' }, token),
  adminSetDrawScoreFormat: (clubId: string, tournamentId: string, scoreFormat: ScoreFormatKey, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/score-format`, { method: 'PATCH', body: JSON.stringify({ scoreFormat }) }, token),
  adminSetDrawPalette: (clubId: string, tournamentId: string, palette: TournoiPaletteKey, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/palette`, { method: 'PATCH', body: JSON.stringify({ palette }) }, token),
  adminSetDrawVisibility: (clubId: string, tournamentId: string, body: DrawVisibilityPatch, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/visibility`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminGetConvocations: (clubId: string, tournamentId: string, token: string) =>
    request<ConvocationsView>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/convocations`, {}, token),
  adminPlanConvocations: (clubId: string, tournamentId: string, body: ConvocationPlanBody, token: string) =>
    request<ConvocationsView>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/convocations/plan`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminSetConvocation: (clubId: string, tournamentId: string, regId: string, at: string, token: string) =>
    request<ConvocationsView>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/convocations/${regId}`, { method: 'PATCH', body: JSON.stringify({ at }) }, token),
  adminSetAskParticipation: (clubId: string, tournamentId: string, ask: boolean, token: string) =>
    request<ConvocationsView>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/convocations`, { method: 'PATCH', body: JSON.stringify({ askParticipation: ask }) }, token),
  adminSendConvocations: (clubId: string, tournamentId: string, token: string) =>
    request<ConvocationsView & { sent: number }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/convocations/send`, { method: 'POST' }, token),
  adminAnnounceDrawCourt: (clubId: string, tournamentId: string, matchId: string, courtLabel: string | null, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/matches/${matchId}/court`, { method: 'PATCH', body: JSON.stringify({ courtLabel }) }, token),
  adminStartDrawMatch: (clubId: string, tournamentId: string, matchId: string, courtLabel: string | null, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/matches/${matchId}/start`, { method: 'POST', body: JSON.stringify({ courtLabel }) }, token),
  adminUnstartDrawMatch: (clubId: string, tournamentId: string, matchId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/matches/${matchId}/start`, { method: 'DELETE' }, token),
  adminEnterScore: (clubId: string, tournamentId: string, matchId: string, body: { sets?: number[][]; winner: 1 | 2; forfeitTeam?: 1 | 2 }, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/matches/${matchId}/score`, { method: 'PUT', body: JSON.stringify(body) }, token),
  adminClearScore: (clubId: string, tournamentId: string, matchId: string, resetDownstream: boolean, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/matches/${matchId}/score${resetDownstream ? '?resetDownstream=1' : ''}`, { method: 'DELETE' }, token),
  adminExportDrawRanking: async (clubId: string, tournamentId: string, token: string): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/tournaments/${tournamentId}/draw/export`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },

  // --- Espace juge-arbitre (le J/A connecté gère SES tournois) ---
  getRefereeTournaments: (slug: string, scope: 'upcoming' | 'past', token: string) =>
    request<RefereeTournamentRow[]>(`/api/clubs/${slug}/me/referee/tournaments?scope=${scope}`, {}, token),
  getRefereeRegistrations: (slug: string, tournamentId: string, token: string) =>
    request<RefereeRegistrationRow[]>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations`, {}, token),
  refereePromoteRegistration: (slug: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/${regId}/promote`, { method: 'POST' }, token),
  refereeRemoveRegistration: (slug: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/${regId}`, { method: 'DELETE' }, token),

  // Réglage de contact de l'hôte (par club) + découverte du canal depuis les fiches.
  // Le nom `setRefereeContactPolicy` est le miroir du CHEMIN HTTP (`contact-policy`), qui ne
  // change pas, alors que la méthode de service s'appelle désormais `setRefereeContact` —
  // ne pas « harmoniser » les deux au passage.
  getRefereeContactPolicy: (slug: string, token: string) =>
    request<RefereeContactSettings>(`/api/clubs/${slug}/me/referee/contact-policy`, {}, token),
  setRefereeContactPolicy: (slug: string, patch: Partial<Pick<RefereeContactSettings, 'policy' | 'messaging' | 'phone' | 'email'>>, token: string) =>
    request<Omit<RefereeContactSettings, 'suggested'>>(`/api/clubs/${slug}/me/referee/contact-policy`, { method: 'PATCH', body: JSON.stringify(patch) }, token),
  // Réglages par défaut du J/A, recopiés sur chaque tournoi où il est désigné.
  getRefereeDefaults: (slug: string, token: string) =>
    request<RefereeDefaults>(`/api/clubs/${slug}/me/referee/defaults`, {}, token),
  setRefereeDefaults: (slug: string, patch: RefereeDefaults, token: string) =>
    request<RefereeDefaults>(`/api/clubs/${slug}/me/referee/defaults`, { method: 'PATCH', body: JSON.stringify(patch) }, token),
  getRefereeContact: (tournamentId: string, token: string) =>
    request<RefereeContact>(`/api/tournaments/${tournamentId}/referee-contact`, {}, token),
  getOrganizerContact: (eventId: string, token: string) =>
    request<RefereeContact>(`/api/events/${eventId}/organizer-contact`, {}, token),
  contactTournamentReferee: (tournamentId: string, token: string) =>
    request<ConversationSummary>(`/api/tournaments/${tournamentId}/contact-referee`, { method: 'POST' }, token),
  contactEventOrganizer: (eventId: string, token: string) =>
    request<ConversationSummary>(`/api/events/${eventId}/contact-organizer`, { method: 'POST' }, token),

  // --- Table de marque du J/A ---
  getRefereeMarkTable: (slug: string, tournamentId: string, token: string) =>
    request<MarkTableView>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/mark-table`, {}, token),
  getRefereeMarkTableLog: (slug: string, tournamentId: string, token: string) =>
    request<MarkTableLogEntry[]>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/mark-table/log`, {}, token),
  refereeSetPresence: (slug: string, tournamentId: string, regId: string, side: MarkTableSide, presence: MarkTablePresence, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/${regId}/presence`, { method: 'POST', body: JSON.stringify({ side, presence }) }, token),
  refereeForfeit: (slug: string, tournamentId: string, regId: string, side: MarkTableSide, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/${regId}/forfeit`, { method: 'POST', body: JSON.stringify({ side }) }, token),
  refereeReplacePlayer: (slug: string, tournamentId: string, regId: string, side: MarkTableSide, newUserId: string, token: string, releaseWaitlistedRegId: string | null = null) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/${regId}/replace`, { method: 'POST', body: JSON.stringify({ side, newUserId, releaseWaitlistedRegId }) }, token),
  refereeAddToBench: (slug: string, tournamentId: string, userId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/bench`, { method: 'POST', body: JSON.stringify({ userId }) }, token),
  refereeRemoveFromBench: (slug: string, tournamentId: string, userId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/bench/${userId}`, { method: 'DELETE' }, token),
  refereePairFromBench: (slug: string, tournamentId: string, userAId: string, userBId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/bench/pair`, { method: 'POST', body: JSON.stringify({ userAId, userBId }) }, token),
  refereeAddLateRegistration: (slug: string, tournamentId: string, captainUserId: string, partnerUserId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations`, { method: 'POST', body: JSON.stringify({ captainUserId, partnerUserId }) }, token),
  refereeMarkTablePromote: (slug: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/mark-table/registrations/${regId}/promote`, { method: 'POST' }, token),
  refereeMarkTableRemove: (slug: string, tournamentId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/mark-table/registrations/${regId}`, { method: 'DELETE' }, token),
  refereeMarkTableContact: (slug: string, tournamentId: string, userId: string, token: string) =>
    request<ConversationSummary>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/mark-table/contact`, { method: 'POST', body: JSON.stringify({ userId }) }, token),

  // --- Tableaux TMC du J/A ---
  refereeGetDraw: (slug: string, tournamentId: string, token: string) =>
    request<TournamentDraw>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw`, {}, token),
  refereeUpdateDrawWeights: (slug: string, tournamentId: string, weights: DrawWeightInput[], token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/weights`, { method: 'PATCH', body: JSON.stringify({ weights }) }, token),
  refereeImportRegistrations: (slug: string, tournamentId: string, rows: RegistrationImportPayload[], token: string) =>
    request<RegistrationImportResult>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/registrations/import`, { method: 'POST', body: JSON.stringify({ rows }) }, token),
  /** `seedCount` omis = nombre de têtes de série de la règle fédérale. */
  refereeComposeDraw: (slug: string, tournamentId: string, mode: DrawMode, token: string, seedCount?: number | null) =>
    request<TournamentDraw>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/compose`, { method: 'POST', body: JSON.stringify({ mode, seedCount }) }, token),
  refereeSwapDrawSlots: (slug: string, tournamentId: string, a: { matchId: string; slot: 1 | 2 }, b: { matchId: string; slot: 1 | 2 }, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/swap`, { method: 'POST', body: JSON.stringify({ a, b }) }, token),
  refereeStartDraw: (slug: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/start`, { method: 'POST' }, token),
  refereeDiscardDraw: (slug: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw`, { method: 'DELETE' }, token),
  refereeResetDraw: (slug: string, tournamentId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/reset`, { method: 'POST' }, token),
  refereeSetDrawScoreFormat: (slug: string, tournamentId: string, scoreFormat: ScoreFormatKey, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/score-format`, { method: 'PATCH', body: JSON.stringify({ scoreFormat }) }, token),
  refereeSetDrawPalette: (slug: string, tournamentId: string, palette: TournoiPaletteKey, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/palette`, { method: 'PATCH', body: JSON.stringify({ palette }) }, token),
  refereeSetDrawVisibility: (slug: string, tournamentId: string, body: DrawVisibilityPatch, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/visibility`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  refereeGetConvocations: (slug: string, tournamentId: string, token: string) =>
    request<ConvocationsView>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/convocations`, {}, token),
  refereePlanConvocations: (slug: string, tournamentId: string, body: ConvocationPlanBody, token: string) =>
    request<ConvocationsView>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/convocations/plan`, { method: 'POST', body: JSON.stringify(body) }, token),
  refereeSetConvocation: (slug: string, tournamentId: string, regId: string, at: string, token: string) =>
    request<ConvocationsView>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/convocations/${regId}`, { method: 'PATCH', body: JSON.stringify({ at }) }, token),
  refereeSetAskParticipation: (slug: string, tournamentId: string, ask: boolean, token: string) =>
    request<ConvocationsView>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/convocations`, { method: 'PATCH', body: JSON.stringify({ askParticipation: ask }) }, token),
  refereeSendConvocations: (slug: string, tournamentId: string, token: string) =>
    request<ConvocationsView & { sent: number }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/convocations/send`, { method: 'POST' }, token),
  refereeAnnounceDrawCourt: (slug: string, tournamentId: string, matchId: string, courtLabel: string | null, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/matches/${matchId}/court`, { method: 'PATCH', body: JSON.stringify({ courtLabel }) }, token),
  refereeStartDrawMatch: (slug: string, tournamentId: string, matchId: string, courtLabel: string | null, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/matches/${matchId}/start`, { method: 'POST', body: JSON.stringify({ courtLabel }) }, token),
  refereeUnstartDrawMatch: (slug: string, tournamentId: string, matchId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/matches/${matchId}/start`, { method: 'DELETE' }, token),
  refereeEnterScore: (slug: string, tournamentId: string, matchId: string, body: { sets?: number[][]; winner: 1 | 2; forfeitTeam?: 1 | 2 }, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/matches/${matchId}/score`, { method: 'PUT', body: JSON.stringify(body) }, token),
  refereeClearScore: (slug: string, tournamentId: string, matchId: string, resetDownstream: boolean, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/matches/${matchId}/score${resetDownstream ? '?resetDownstream=1' : ''}`, { method: 'DELETE' }, token),
  refereeExportDrawRanking: async (slug: string, tournamentId: string, token: string): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/draw/export`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },
};
