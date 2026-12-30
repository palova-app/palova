// Appels de l'API — account. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import type { DemoBannerInfo } from '@/components/club/DemoBanner';
import { BASE_URL, request } from './client';
import { NotificationPage, NotifPrefRow, Sport, ManagedClub, MyReservation, DoorAccess, PlayerProfile, ClubSummary, ClubBrand, ClubDetail, PublicResource, ClubAvailability, RegisterBody, AuthResponse, RegisterPending, AccountDeletionSummary, Sex, PlayingSide, Handedness, NationalTournament, NationalOpenMatch, MyProfile, LegalDocumentKey, StatsVisibility, ClubMemberSearchResult, Friend, FollowRelation, FriendRelation, FriendRequests, FriendsAgendaItem, PlayerSuggestion } from './types';

/** Nombre max de membres affichés dans une liste « Membres du club » (recherche d'annuaire). */
export const MEMBER_LIST_MAX = 8;

export const accountApi = {
  // --- Public ---
  getSports: () => request<Sport[]>('/api/sports'),

  listClubs: (filters: { sport?: string; city?: string; q?: string; region?: string; lat?: number; lng?: number; dept?: string[] } = {}) => {
    const qs = new URLSearchParams();
    if (filters.sport)  qs.set('sport', filters.sport);
    if (filters.city)   qs.set('city', filters.city);
    if (filters.q)      qs.set('q', filters.q);
    if (filters.region) qs.set('region', filters.region);
    if (typeof filters.lat === 'number' && typeof filters.lng === 'number') {
      qs.set('lat', String(filters.lat));
      qs.set('lng', String(filters.lng));
    }
    if (filters.dept && filters.dept.length) qs.set('dept', filters.dept.join(','));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<ClubSummary[]>(`/api/clubs${suffix}`);
  },

  getClub: (slug: string) => request<ClubDetail>(`/api/clubs/${slug}`),

  listNationalTournaments: () => request<NationalTournament[]>('/api/tournaments/national'),

  /** Vitrine palova.fr : parties ouvertes publiques agrégées tous clubs (7 jours, jamais pleines). Alimente aussi l'onglet « Parties » de /decouvrir (lib/club/discover.ts). */
  listNationalOpenMatches: () => request<NationalOpenMatch[]>('/api/open-matches/national'),

  /** Résout un libellé de sous-domaine (slug actuel ou alias historique) ET répond au verrou
   *  de publication du site. 404 si inconnu.
   *
   *  `token` facultatif : le layout serveur forwarde la session quand il y en a une, pour
   *  savoir si le lecteur est des nôtres (`insider`). `brand` n'est rempli que quand le club
   *  n'est pas publié — c'est ce qui permet de peindre la page « ouverture prochaine » côté
   *  serveur, sans second appel ni clignotement de thème. */
  resolveClubSlug: (slug: string, token?: string) =>
    request<{
      slug: string;
      moved: boolean;
      published: boolean;
      insider: boolean;
      brand: ClubBrand | null;
      /** Identifiant du joueur vitrine, sur un club de démonstration uniquement. Sinon `null`. */
      demo: DemoBannerInfo | null;
      // ⚠️ `request(path, options, token)` — le jeton est le TROISIÈME argument, pas une clé
      // de l'objet d'options. `token` undefined → aucun en-tête Authorization, donc anonyme.
    }>(`/api/clubs/_resolve/${slug}`, {}, token),

  getResource: (resourceId: string) => request<PublicResource>(`/api/resources/${resourceId}`),

  getClubAvailability: (slug: string, date: string, duration: number, clubSportId?: string) =>
    request<ClubAvailability[]>(`/api/clubs/${slug}/availability?date=${date}&duration=${duration}${clubSportId ? `&clubSportId=${clubSportId}` : ''}`),

  // --- Compte ---
  // L'inscription ne renvoie plus de token : elle déclenche l'envoi d'un code par email.
  register: (body: RegisterBody) =>
    request<RegisterPending>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  verifyEmail: (email: string, code: string) =>
    request<AuthResponse>('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ email, code }) }),

  resendCode: (email: string) =>
    request<{ ok: boolean; devCode?: string }>('/api/auth/resend-code', { method: 'POST', body: JSON.stringify({ email }) }),

  /** Formulaire public de contact (prospects). `website` = pot de miel : toujours vide chez un
   *  humain, il fait répondre 200 sans rien transmettre quand un robot le remplit. Toujours en
   *  multipart (FormData) : un seul chemin, avec ou sans pièce jointe — fetch dédié comme
   *  uploadChatImage (pas de Content-Type JSON à poser à la main). */
  sendContactMessage: async (
    body: { name: string; email: string; club?: string; message: string; website?: string; elapsedMs?: number; files?: File[] },
  ): Promise<{ ok: boolean }> => {
    const form = new FormData();
    form.append('name', body.name);
    form.append('email', body.email);
    if (body.club) form.append('club', body.club);
    form.append('message', body.message);
    form.append('website', body.website ?? '');
    if (body.elapsedMs !== undefined) form.append('elapsedMs', String(Math.round(body.elapsedMs)));
    (body.files ?? []).forEach((f) => form.append('files', f));
    const res = await fetch(`${BASE_URL}/api/contact`, { method: 'POST', body: form });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ ok: boolean }>;
  },

  // Mot de passe oublié : demande un code (réponse neutre), puis réinitialise.
  forgotPassword: (email: string) =>
    request<{ ok: boolean; devCode?: string }>('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),

  resetPassword: (email: string, code: string, newPassword: string) =>
    request<AuthResponse>('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, code, newPassword }) }),

  // Changement de mot de passe par l'utilisateur connecté (fournit l'ancien).
  // Rend un jeton FRAIS : changer son mot de passe révoque les sessions déjà ouvertes
  // (tokenVersion), y compris celle de l'appelant — que le serveur repose lui-même dans sa
  // réponse (cookie HttpOnly), la page n'a rien à réécrire.
  changePassword: (currentPassword: string, newPassword: string, token: string) =>
    request<{ ok: boolean; token: string }>('/api/me/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }, token),

  // Export RGPD (portabilité) — JSON synchrone, 1 export / heure.
  exportMyData: (token: string) => request<Record<string, unknown>>('/api/me/export', {}, token),

  // Suppression de compte (anonymisation) — résumé des blocages/avertissements puis suppression.
  getAccountDeletionSummary: (token: string) =>
    request<AccountDeletionSummary>('/api/me/account-deletion-summary', {}, token),
  deleteMyAccount: (password: string, token: string) =>
    request<{ ok: boolean }>('/api/me', { method: 'DELETE', body: JSON.stringify({ password }) }, token),

  getMyClubs: (token: string) => request<ManagedClub[]>('/api/me/clubs', {}, token),

  /** Hors du cache de l'agenda : relu toutes les 5 s tant que le code se prépare. */
  getReservationAccess: (reservationId: string, token: string) =>
    request<{ access: DoorAccess | null }>(`/api/reservations/${reservationId}/access`, {}, token),
  getMyReservations: (token: string) => request<MyReservation[]>('/api/me/reservations', {}, token),

  // --- Notifications (Lot 1) ---
  getNotifications: (token: string, cursor?: string) =>
    request<NotificationPage>(`/api/me/notifications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, {}, token),
  getUnreadCount: (token: string) =>
    request<{ count: number }>('/api/me/notifications/unread-count', {}, token),
  markNotificationRead: (id: string, token: string) =>
    request<{ ok: boolean }>(`/api/me/notifications/${id}/read`, { method: 'POST' }, token),
  markAllNotificationsRead: (token: string) =>
    request<{ ok: boolean }>('/api/me/notifications/read-all', { method: 'POST' }, token),
  getNotificationPreferences: (token: string) =>
    request<{ preferences: NotifPrefRow[] }>('/api/me/notification-preferences', {}, token),
  updateNotificationPreferences: (preferences: NotifPrefRow[], token: string) =>
    request<{ ok: boolean }>('/api/me/notification-preferences', { method: 'PUT', body: JSON.stringify({ preferences }) }, token),

  // --- Profil joueur ---
  getMyProfile: (token: string) => request<MyProfile>('/api/me/profile', {}, token),

  /** `playerQuery` filtre l'historique par partenaire/adversaire — côté SERVEUR, donc sur
   *  tout l'historique et pas sur la page déjà chargée. Le bilan, lui, n'en dépend pas. */
  getPlayerProfile: (userId: string, token: string, matchesLimit?: number, playerQuery?: string) => {
    const params = new URLSearchParams();
    if (matchesLimit) params.set('matchesLimit', String(matchesLimit));
    if (playerQuery) params.set('q', playerQuery);
    const qs = params.toString();
    return request<PlayerProfile>(`/api/players/${encodeURIComponent(userId)}${qs ? `?${qs}` : ''}`, {}, token);
  },

  requestPlayerStats: (userId: string, token: string) =>
    request<{ ok: boolean }>(`/api/players/${encodeURIComponent(userId)}/stats-request`, { method: 'POST' }, token),
  acceptLegal: (document: LegalDocumentKey, token: string, clubId?: string) =>
    request<{ ok: boolean }>('/api/me/legal/accept', { method: 'POST', body: JSON.stringify({ document, ...(clubId ? { clubId } : {}) }) }, token),

  updateMyProfile: (body: { phone?: string | null; pseudo?: string | null; sex?: Sex | null; playingSide?: PlayingSide | null; dominantHand?: Handedness | null; birthDate?: string | null; locale?: string | null; showInLeaderboard?: boolean; autoMatchProposals?: boolean; acceptsFriendRequests?: boolean; acceptsDirectMessages?: boolean; statsVisibility?: StatsVisibility; preferredSportId?: string | null }, token: string) =>
    request<MyProfile>('/api/me', { method: 'PATCH', body: JSON.stringify(body) }, token),

  // --- Annuaire & adhésion (club courant) ---
  searchClubMembers: (slug: string, q: string, token: string) =>
    request<ClubMemberSearchResult[]>(`/api/clubs/${slug}/members/search?q=${encodeURIComponent(q)}`, {}, token),

  // --- Amis / suivi ---
  listClubFriends: (slug: string, token: string, q?: string) =>
    request<Friend[]>(`/api/clubs/${slug}/friends${q ? `?q=${encodeURIComponent(q)}` : ''}`, {}, token),
  listFollowing: (token: string, q?: string) =>
    request<Friend[]>(`/api/me/following${q ? `?q=${encodeURIComponent(q)}` : ''}`, {}, token),
  listFollowers: (token: string) =>
    request<Friend[]>(`/api/me/followers`, {}, token),
  followUser: (slug: string, userId: string, token: string) =>
    request<FollowRelation>(`/api/clubs/${slug}/follows/${userId}`, { method: 'POST' }, token),
  unfollowUser: (slug: string, userId: string, token: string) =>
    request<FollowRelation>(`/api/clubs/${slug}/follows/${userId}`, { method: 'DELETE' }, token),
  requestFriend: (slug: string, userId: string, token: string) =>
    request<FriendRelation>(`/api/clubs/${slug}/friends/${userId}/request`, { method: 'POST' }, token),
  respondFriend: (slug: string, userId: string, accept: boolean, token: string) =>
    request<FriendRelation>(`/api/clubs/${slug}/friends/${userId}/respond`, { method: 'POST', body: JSON.stringify({ accept }) }, token),
  removeFriend: (slug: string, userId: string, token: string) =>
    request<FriendRelation>(`/api/clubs/${slug}/friends/${userId}`, { method: 'DELETE' }, token),
  listFriendships: (token: string, q?: string) =>
    request<Friend[]>(`/api/me/friendships${q ? `?q=${encodeURIComponent(q)}` : ''}`, {}, token),
  listFriendRequests: (token: string) =>
    request<FriendRequests>(`/api/me/friend-requests`, {}, token),
  getFriendsAgenda: (slug: string, token: string) =>
    request<FriendsAgendaItem[]>(`/api/clubs/${slug}/me/friends-agenda`, {}, token),
  getPlayerSuggestions: (slug: string, token: string) =>
    request<PlayerSuggestion[]>(`/api/clubs/${slug}/me/player-suggestions`, {}, token),
};
