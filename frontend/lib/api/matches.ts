// Appels de l'API — matches. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { BASE_URL, authHeader, request } from './client';
import { MyPadel, FftSheet, PadelResult, MatchThread, MyMatch, FftRankingState, FftRankingList, MatchToRecord, MatchToConfirm, ClubMatch, PlayerMembership, JoinTarget, OpenMatch, OpenMatchMessage, OpenMatchThread, MatchAlert, CreateMatchAlertBody, SlotAlert, CreateSlotAlertBody, CreateClubBody, ClubAdminDetail, MyWalletEntry, MyProfile, MyRating, RatingPoint, ClubLeaderboard, ClubMatchStats, ReportReason } from './types';

export const matchesApi = {
  // --- Résultats de matchs (Lot 2) ---
  recordMatchResult: (reservationId: string, body: { teams: Record<1 | 2, string[]>; sets: [number, number][]; competitive?: boolean }, token: string) =>
    request<{ id: string; status: string }>(`/api/reservations/${reservationId}/match`, { method: 'POST', body: JSON.stringify(body) }, token),
  getMyMatches: (token: string) => request<MyMatch[]>('/api/me/matches', {}, token),
  getMatchesToRecord: (token: string) => request<MatchToRecord[]>('/api/me/matches/to-record', {}, token),
  getMatchesToConfirm: (token: string) => request<MatchToConfirm[]>('/api/me/matches/to-confirm', {}, token),
  confirmMatch: (matchId: string, token: string) =>
    request<{ ok: true }>(`/api/matches/${matchId}/confirm`, { method: 'POST' }, token),
  /** Match interrompu : clos sans vainqueur, sans effet sur le niveau. */
  markMatchUnfinished: (reservationId: string, token: string) =>
    request<{ ok: true }>(`/api/matches/reservations/${reservationId}/unfinished`, { method: 'POST' }, token),
  /** Corriger le score entre joueurs. ⚠️ Ne transporte QUE des manches : le type de partie et
   *  les équipes ne sont pas corrigeables — le serveur ne les accepte pas non plus. */
  correctMatchScore: (matchId: string, sets: [number, number][], token: string) =>
    request<{ ok: true }>(`/api/matches/${matchId}/correct`, { method: 'POST', body: JSON.stringify({ sets }) }, token),
  remindMatch: (matchId: string, token: string) =>
    request<{ reminded: number }>(`/api/matches/${matchId}/remind`, { method: 'POST' }, token),
  getMatchComments: (matchId: string, token: string) =>
    request<MatchThread>(`/api/matches/${matchId}/comments`, {}, token),
  postMatchComment: (matchId: string, body: string, token: string) =>
    request<{ ok: true }>(`/api/matches/${matchId}/comments`, { method: 'POST', body: JSON.stringify({ body }) }, token),
  getClubMatches: (clubId: string, status: string, token: string) =>
    request<ClubMatch[]>(`/api/clubs/${clubId}/admin/matches?status=${encodeURIComponent(status)}`, {}, token),
  voidClubMatch: (clubId: string, matchId: string, body: { reason: string }, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/matches/${matchId}/void`, { method: 'POST', body: JSON.stringify(body) }, token),

  // Adhésions du joueur (clubs dont il est membre + statut abonné).
  getMyMemberships: (token: string) => request<PlayerMembership[]>('/api/me/memberships', {}, token),

  // Épingler/désépingler un club (préférence d'affichage privée, ordonne les listes de clubs).
  setClubFavorite: (clubId: string, favorite: boolean, token: string) =>
    request<{ clubId: string; isFavorite: boolean }>(`/api/me/memberships/${clubId}/favorite`, { method: 'PUT', body: JSON.stringify({ favorite }) }, token),

  // Quitter un club (auto-service) : sort le joueur du fichier membres.
  leaveClub: (clubId: string, token: string) =>
    request<{ ok: true }>(`/api/me/memberships/${clubId}`, { method: 'DELETE' }, token),

  // Portefeuille cross-club (Mon Palova) : abonnements + carnets utilisables, groupés par club.
  getMyWallet: (token: string) => request<MyWalletEntry[]>('/api/me/wallet', {}, token),

  // Auto-inscription du joueur connecté à un club (adhésion automatique, idempotente).
  joinClub: (slug: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${slug}/join`, { method: 'POST' }, token),

  createClub: (body: CreateClubBody, token: string) =>
    request<ClubAdminDetail>('/api/clubs', { method: 'POST', body: JSON.stringify(body) }, token),

  // --- Parties ouvertes (visibles de tous ; token facultatif) ---
  getOpenMatches: (slug: string, token?: string) =>
    request<OpenMatch[]>(`/api/clubs/${slug}/open-matches`, {}, token),
  getOpenMatch: (slug: string, id: string, token?: string) =>
    request<OpenMatch>(`/api/clubs/${slug}/open-matches/${id}`, {}, token),
  // `settlement` : comment le joueur règle sa part. Fusionné dans le MÊME corps JSON que `target`
  // (la route ne connaît qu'un seul body `{ team?, slot?, settle?, packageId? }`) — un 5ᵉ
  // paramètre séparé ici, pas dans le body, pour que `settle` reste indépendant d'une place
  // ciblée. `PACKAGE` règle sur-le-champ avec un carnet/porte-monnaie — packageId requis.
  joinOpenMatch: (
    slug: string, id: string, token: string, target?: JoinTarget,
    settlement?: { settle: 'CLUB' | 'ONLINE' } | { settle: 'PACKAGE'; packageId: string },
  ) =>
    // ⚠️ `dueCents` = ce qui reste à régler UNE FOIS l'abonnement du joueur appliqué (le serveur
    // le pose au moment du join). C'est lui, jamais le montant affiché avant le clic, qui dit
    // s'il y a encore un formulaire de carte à ouvrir.
    request<{ id: string; dueCents?: number }>(`/api/clubs/${slug}/open-matches/${id}/join`, {
      method: 'POST',
      ...((target || settlement) ? { body: JSON.stringify({ ...(target ?? {}), ...(settlement ?? {}) }) } : {}),
    }, token),

  /** Confirme côté serveur le règlement de SA part après validation Stripe. Idempotent (le
   *  webhook peut avoir déjà basculé DUE → PAID avant le retour client). */
  confirmParticipantPayment: (slug: string, matchId: string, stripePaymentIntentId: string, token: string) =>
    request<{ ok: true }>(
      `/api/clubs/${slug}/open-matches/${matchId}/participants/me/confirm-payment`,
      { method: 'POST', body: JSON.stringify({ stripePaymentIntentId }) },
      token,
    ),
  leaveOpenMatch: (slug: string, id: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/open-matches/${id}/join`, { method: 'DELETE' }, token),
  removeOpenMatchPlayer: (slug: string, id: string, userId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/open-matches/${id}/participants/${userId}`, { method: 'DELETE' }, token),
  setOpenMatchTeams: (slug: string, id: string, teams: Record<string, 1 | 2>, token: string, slots?: Record<string, number>) =>
    request<{ id: string }>(`/api/clubs/${slug}/open-matches/${id}/participants/teams`, { method: 'POST', body: JSON.stringify({ teams, slots }) }, token),
  /** `place` : cf. `addReservationPlayer` — même règle, même refus. */
  addOpenMatchPlayer: (slug: string, id: string, userId: string, token: string, place?: { team?: 1 | 2; slot?: number }) =>
    request<{ id: string }>(`/api/clubs/${slug}/open-matches/${id}/participants`, { method: 'POST', body: JSON.stringify({ userId, ...place }) }, token),
  listMyMatchAlerts: (slug: string, token: string) =>
    request<MatchAlert[]>(`/api/clubs/${slug}/match-alerts`, {}, token),
  createMatchAlert: (slug: string, body: CreateMatchAlertBody, token: string) =>
    request<MatchAlert>(`/api/clubs/${slug}/match-alerts`, { method: 'POST', body: JSON.stringify(body) }, token),
  deleteMatchAlert: (slug: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${slug}/match-alerts/${id}`, { method: 'DELETE' }, token),
  listMySlotAlerts: (slug: string, token: string) =>
    request<SlotAlert[]>(`/api/clubs/${slug}/slot-alerts`, {}, token),
  createSlotAlert: (slug: string, body: CreateSlotAlertBody, token: string) =>
    request<SlotAlert>(`/api/clubs/${slug}/slot-alerts`, { method: 'POST', body: JSON.stringify(body) }, token),
  deleteSlotAlert: (slug: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${slug}/slot-alerts/${id}`, { method: 'DELETE' }, token),
  getChatMessages: (slug: string, id: string, token: string) =>
    request<OpenMatchThread>(`/api/clubs/${slug}/open-matches/${id}/chat/messages`, {}, token),
  postChatMessage: (slug: string, id: string, body: string, token: string) =>
    request<OpenMatchMessage>(`/api/clubs/${slug}/open-matches/${id}/chat/messages`, { method: 'POST', body: JSON.stringify({ body }) }, token),
  /** Upload photo : fetch dédié (FormData — pas de Content-Type JSON), pattern uploadDmImage. */
  uploadChatImage: async (slug: string, id: string, file: File, caption: string, token: string): Promise<OpenMatchMessage> => {
    const form = new FormData();
    form.append('image', file);
    if (caption) form.append('body', caption);
    const res = await fetch(`${BASE_URL}/api/clubs/${slug}/open-matches/${id}/chat/images`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<OpenMatchMessage>;
  },
  editChatMessage: (slug: string, id: string, messageId: string, body: string, token: string) =>
    request<OpenMatchMessage>(`/api/clubs/${slug}/open-matches/${id}/chat/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ body }) }, token),
  deleteChatMessage: (slug: string, id: string, messageId: string, token: string) =>
    request<OpenMatchMessage>(`/api/clubs/${slug}/open-matches/${id}/chat/messages/${messageId}`, { method: 'DELETE' }, token),
  reportChatMessage: (slug: string, id: string, messageId: string, reason: ReportReason, detail: string | null, token: string) =>
    request<{ id: string }>(`/api/clubs/${slug}/open-matches/${id}/chat/messages/${messageId}/report`,
      { method: 'POST', body: JSON.stringify({ reason, detail }) }, token),

  // --- Niveau Glicko-2 ---
  getMyPadel: (token: string) => request<MyPadel>('/api/me/padel', {}, token),
  getMyFftSheet: (token: string) => request<{ sheet: FftSheet | null }>('/api/me/padel/sheet', {}, token),
  getMyPadelResults: (token: string) => request<PadelResult[]>('/api/me/padel/results', {}, token),
  saveMyRank: (body: { month: string; rank: number; confirmed: boolean }, token: string) =>
    request<MyPadel>('/api/me/padel/ranks', { method: 'PUT', body: JSON.stringify(body) }, token),
  deleteMyRank: (month: string, token: string) => request<MyPadel>(`/api/me/padel/ranks/${month}`, { method: 'DELETE' }, token),
  saveMyPadelSettings: (body: { goal?: number | null; shared?: boolean }, token: string) =>
    request<MyPadel>('/api/me/padel/settings', { method: 'PATCH', body: JSON.stringify(body) }, token),
  /** Le tableau national, joueur connecté seulement. */
  getFftRankingList: (f: { sex: 'MALE' | 'FEMALE'; month?: string; league?: string; q?: string; page?: number }, token: string) => {
    const qs = new URLSearchParams({ sex: f.sex });
    if (f.month) qs.set('month', f.month);
    if (f.league) qs.set('league', f.league);
    if (f.q) qs.set('q', f.q);
    if (f.page && f.page > 1) qs.set('page', String(f.page));
    return request<FftRankingList>(`/api/fft-ranking/list?${qs}`, {}, token);
  },
  getMyFftRanking: (token: string) => request<FftRankingState>('/api/fft-ranking/me', {}, token),
  confirmMyFftRanking: (league: string, token: string, nameKey?: string) =>
    request<{ ok: true }>('/api/fft-ranking/me/confirm', { method: 'POST', body: JSON.stringify({ league, nameKey }) }, token),
  rejectMyFftRanking: (league: string, token: string, nameKey?: string) =>
    request<{ ok: true }>('/api/fft-ranking/me/reject', { method: 'POST', body: JSON.stringify({ league, nameKey }) }, token),

  getMyRating: (token: string, sport?: string) =>
    request<MyRating | null>(`/api/me/rating${sport ? `?sport=${encodeURIComponent(sport)}` : ''}`, {}, token),

  calibrateRating: (selfLevel: number | null, token: string, sport?: string) =>
    request<MyRating>('/api/me/rating/calibrate', { method: 'POST', body: JSON.stringify({ selfLevel, ...(sport ? { sport } : {}) }) }, token),

  getRatingHistory: (token: string, sport?: string) =>
    request<RatingPoint[]>(`/api/me/rating/history${sport ? `?sport=${encodeURIComponent(sport)}` : ''}`, {}, token),

  // ⚠️ `token` facultatif : lecture publique depuis le 2026-08-11. Sans lui, le serveur rend
  // les mêmes entrées et `me: null` (le visiteur n'a pas de place à situer).
  getClubLeaderboard: (slug: string, token: string | null, sport = 'padel') =>
    request<ClubLeaderboard>(`/api/clubs/${encodeURIComponent(slug)}/leaderboard?sport=${encodeURIComponent(sport)}`, {}, token ?? undefined),

  getMyClubMatchStats: (slug: string, token: string, sport = 'padel') =>
    request<ClubMatchStats>(`/api/clubs/${encodeURIComponent(slug)}/me/match-stats?sport=${encodeURIComponent(sport)}`, {}, token),

  // Upload d'avatar en FormData — fetch dédié : request() force Content-Type JSON.
  uploadMyAvatar: async (file: File, token: string): Promise<MyProfile> => {
    const form = new FormData();
    form.append('avatar', file);
    const res = await fetch(`${BASE_URL}/api/me/avatar`, {
      method: 'POST',
      headers: authHeader(token),
      body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json();
  },
};
