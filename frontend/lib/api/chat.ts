// Appels de l'API — chat. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { BASE_URL, authHeader, request } from './client';
import { MyQuotaStatus, Subscription, MemberPackage, MyPaymentMethod, MyPayment, MyTournamentRegistration, DmUserInfo, DmReaction, DmMessage, DmMeta, ConversationSummary, InboxThread, GroupChatMessage, GroupChatView, ReportReason, MyClubMembership, MyEventRegistration } from './types';

export const chatApi = {
  // --- Messagerie privée ---
  listConversations: (token: string) => request<ConversationSummary[]>('/api/me/conversations', {}, token),
  openConversation: (otherUserId: string, token: string, clubSlug?: string | null) =>
    request<ConversationSummary>('/api/me/conversations', { method: 'POST', body: JSON.stringify({ otherUserId, clubSlug }) }, token),
  getDmMessages: (conversationId: string, token: string, before?: string | null) =>
    request<{ messages: DmMessage[]; meta: DmMeta }>(
      `/api/conversations/${conversationId}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`, {}, token),
  postDmMessage: (conversationId: string, body: string, token: string) =>
    request<DmMessage>(`/api/conversations/${conversationId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }, token),
  editDmMessage: (conversationId: string, messageId: string, body: string, token: string) =>
    request<DmMessage>(`/api/conversations/${conversationId}/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ body }) }, token),
  deleteDmMessage: (conversationId: string, messageId: string, token: string) =>
    request<DmMessage>(`/api/conversations/${conversationId}/messages/${messageId}`, { method: 'DELETE' }, token),
  reportDmMessage: (conversationId: string, messageId: string, reason: ReportReason, detail: string | null, token: string) =>
    request<{ id: string }>(`/api/conversations/${conversationId}/messages/${messageId}/report`,
      { method: 'POST', body: JSON.stringify({ reason, detail }) }, token),
  addDmReaction: (conversationId: string, messageId: string, emoji: string, token: string) =>
    request<DmReaction[]>(`/api/conversations/${conversationId}/messages/${messageId}/reactions`,
      { method: 'POST', body: JSON.stringify({ emoji }) }, token),
  removeDmReaction: (conversationId: string, messageId: string, emoji: string, token: string) =>
    request<DmReaction[]>(`/api/conversations/${conversationId}/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`,
      { method: 'DELETE' }, token),
  markConversationRead: (conversationId: string, token: string) =>
    request<{ lastReadAt: string }>(`/api/conversations/${conversationId}/read`, { method: 'POST' }, token),
  /** Avance le curseur de lecture d'UN fil (dm/group/match) et éteint sa cloche — point de
   *  passage unique des trois familles (cf. spec « boîte de réception unique »). `groupKind`
   *  n'est requis que pour un groupe (tournoi/event). */
  markInboxRead: (kind: 'dm' | 'group' | 'match', id: string, token: string, groupKind?: 'tournament' | 'event') =>
    request<{ ok: boolean }>('/api/me/inbox/read', { method: 'POST', body: JSON.stringify({ kind, id, groupKind }) }, token),
  /** Les trois familles de fils, triées par récence — la boîte de réception de /me/messages. */
  getInbox: (token: string) => request<InboxThread[]>('/api/me/inbox', {}, token),
  /** Total des non-lus des trois familles — pastille 💬 du header. */
  getInboxUnread: (token: string) => request<{ count: number }>('/api/me/inbox/unread', {}, token),
  sendTyping: (conversationId: string, token: string) =>
    request<{ ok: true }>(`/api/conversations/${conversationId}/typing`, { method: 'POST' }, token),
  /** Upload photo : fetch dédié (FormData — pas de Content-Type JSON), pattern uploadMyAvatar. */
  uploadDmImage: async (conversationId: string, file: File, caption: string, token: string): Promise<DmMessage> => {
    const form = new FormData();
    form.append('image', file);
    if (caption) form.append('body', caption);
    const res = await fetch(`${BASE_URL}/api/conversations/${conversationId}/images`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<DmMessage>;
  },
  blockUser: (userId: string, token: string) =>
    request<{ blocked: true }>(`/api/me/blocks/${userId}`, { method: 'POST' }, token),
  unblockUser: (userId: string, token: string) =>
    request<{ blocked: false }>(`/api/me/blocks/${userId}`, { method: 'DELETE' }, token),
  listBlockedUsers: (token: string) => request<DmUserInfo[]>('/api/me/blocks', {}, token),

  getMyClubMembership: (slug: string, token: string) =>
    request<MyClubMembership>(`/api/clubs/${slug}/me/membership`, {}, token),

  updateMyClubMembership: (slug: string, membershipNo: string, token: string) =>
    request<MyClubMembership>(`/api/clubs/${slug}/me/membership`, { method: 'PATCH', body: JSON.stringify({ membershipNo }) }, token),

  // Soldes prépayés du joueur sur ce club.
  getMyClubPackages: (slug: string, token: string) =>
    request<MemberPackage[]>(`/api/clubs/${slug}/me/packages`, {}, token),

  // Le club a-t-il déjà une carte enregistrée pour le joueur (empreinte no-show) ?
  getMyCardStatus: (slug: string, token: string) =>
    request<{ hasCardOnFile: boolean }>(`/api/clubs/${slug}/me/card-status`, {}, token),

  // Carte enregistrée du joueur (club courant) : marque + 4 chiffres + expiration.
  getMyPaymentMethod: (slug: string, token: string) =>
    request<MyPaymentMethod | null>(`/api/clubs/${slug}/me/payment-method`, {}, token),
  removeMyPaymentMethod: (slug: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${slug}/me/payment-method`, { method: 'DELETE' }, token),
  /** Enregistrer/remplacer sa carte depuis le profil, temps 1 : le SetupIntent. */
  createMyPaymentMethodSetup: (slug: string, token: string) =>
    request<{ clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret: string | null; type: 'setup' }>(
      `/api/clubs/${encodeURIComponent(slug)}/me/payment-method/setup-intent`,
      { method: 'POST', body: JSON.stringify({}) }, token),
  /** Temps 2 : attacher la carte (repointe les abonnements, détache l'ancienne). */
  confirmMyPaymentMethod: (slug: string, stripeSetupIntentId: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${encodeURIComponent(slug)}/me/payment-method/confirm`,
      { method: 'POST', body: JSON.stringify({ stripeSetupIntentId }) }, token),

  // Historique des paiements du joueur (club courant).
  getMyPayments: (slug: string, token: string) =>
    request<MyPayment[]>(`/api/clubs/${slug}/me/payments`, {}, token),

  // Abonnements actifs du joueur sur ce club.
  getMyClubSubscriptions: (slug: string, token: string) =>
    request<Subscription[]>(`/api/clubs/${slug}/me/subscriptions`, {}, token),
  /** Arrêt d'un abonnement par l'abonné LUI-MÊME (art. L215-1-1 : un contrat souscrit en
   *  ligne doit pouvoir être résilié en ligne aussi simplement). Le serveur refuse en 409
   *  `COMMITMENT_NOT_ENDED` tant qu'un engagement court — sauf sortie libre. */
  cancelMyClubSubscription: (slug: string, id: string, cancelAt: string, token: string) =>
    request<{ id: string; cancelAt: string | null }>(`/api/clubs/${slug}/me/subscriptions/${id}/cancel`,
      { method: 'POST', body: JSON.stringify({ cancelAt }) }, token),

  getMyQuotaStatus: (slug: string, token: string) =>
    request<MyQuotaStatus | null>(`/api/clubs/${slug}/me/quota-status`, {}, token),

  getMyTournaments: (token: string) => request<MyTournamentRegistration[]>('/api/me/tournaments', {}, token),

  getMyEvents: (token: string) => request<MyEventRegistration[]>('/api/me/events', {}, token),

  // --- Groupe de chat (tournoi) ---
  getTournamentGroupChat: (slug: string, tournamentId: string, token: string) =>
    request<GroupChatView>(`/api/clubs/${slug}/tournaments/${tournamentId}/group-chat/messages`, {}, token),
  postTournamentGroupChatMessage: (slug: string, tournamentId: string, body: string, token: string) =>
    request<GroupChatMessage>(`/api/clubs/${slug}/tournaments/${tournamentId}/group-chat/messages`, { method: 'POST', body: JSON.stringify({ body }) }, token),
  /** Upload photo : fetch dédié (FormData — pas de Content-Type JSON), pattern uploadDmImage. */
  uploadTournamentGroupChatImage: async (slug: string, tournamentId: string, file: File, caption: string, token: string): Promise<GroupChatMessage> => {
    const form = new FormData();
    form.append('image', file);
    if (caption) form.append('body', caption);
    const res = await fetch(`${BASE_URL}/api/clubs/${slug}/tournaments/${tournamentId}/group-chat/images`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<GroupChatMessage>;
  },
  refereeToggleTournamentGroupChat: (slug: string, tournamentId: string, enabled: boolean, token: string) =>
    request<{ ok: true }>(`/api/clubs/${slug}/me/referee/tournaments/${tournamentId}/group-chat/toggle`, { method: 'POST', body: JSON.stringify({ enabled }) }, token),
  adminToggleTournamentGroupChat: (clubId: string, tournamentId: string, enabled: boolean, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/tournaments/${tournamentId}/group-chat/toggle`, { method: 'POST', body: JSON.stringify({ enabled }) }, token),

  // --- Groupe de chat (event) ---
  getEventGroupChat: (slug: string, eventId: string, token: string) =>
    request<GroupChatView>(`/api/clubs/${slug}/events/${eventId}/group-chat/messages`, {}, token),
  postEventGroupChatMessage: (slug: string, eventId: string, body: string, token: string) =>
    request<GroupChatMessage>(`/api/clubs/${slug}/events/${eventId}/group-chat/messages`, { method: 'POST', body: JSON.stringify({ body }) }, token),
  /** Upload photo : fetch dédié (FormData — pas de Content-Type JSON), pattern uploadDmImage. */
  uploadEventGroupChatImage: async (slug: string, eventId: string, file: File, caption: string, token: string): Promise<GroupChatMessage> => {
    const form = new FormData();
    form.append('image', file);
    if (caption) form.append('body', caption);
    const res = await fetch(`${BASE_URL}/api/clubs/${slug}/events/${eventId}/group-chat/images`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<GroupChatMessage>;
  },
  adminToggleEventGroupChat: (clubId: string, eventId: string, enabled: boolean, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/events/${eventId}/group-chat/toggle`, { method: 'POST', body: JSON.stringify({ enabled }) }, token),

  /** Corrige son propre message du groupe. Même aiguillage kind→segment que le signalement. */
  editGroupChatMessage: (kind: 'tournament' | 'event', slug: string, objectId: string, messageId: string, body: string, token: string) => {
    const segment = kind === 'tournament' ? 'tournaments' : 'events';
    return request<GroupChatMessage>(`/api/clubs/${slug}/${segment}/${objectId}/group-chat/messages/${messageId}`,
      { method: 'PATCH', body: JSON.stringify({ body }) }, token);
  },
  /** Retire un message du groupe (auteur, hôte de l'épreuve, ou staff). */
  deleteGroupChatMessage: (kind: 'tournament' | 'event', slug: string, objectId: string, messageId: string, token: string) => {
    const segment = kind === 'tournament' ? 'tournaments' : 'events';
    return request<GroupChatMessage>(`/api/clubs/${slug}/${segment}/${objectId}/group-chat/messages/${messageId}`,
      { method: 'DELETE' }, token);
  },

  /** Sourdine du groupe pour moi (email + push coupés). Même aiguillage kind→segment que le signalement. */
  setGroupChatMuted: (kind: 'tournament' | 'event', slug: string, objectId: string, muted: boolean, token: string) => {
    const segment = kind === 'tournament' ? 'tournaments' : 'events';
    return request<{ muted: boolean }>(`/api/clubs/${slug}/${segment}/${objectId}/group-chat/mute`,
      { method: 'POST', body: JSON.stringify({ muted }) }, token);
  },

  // --- Groupe de chat (tournoi/event) : signalement, même pattern que reportChatMessage ---
  reportGroupChatMessage: (kind: 'tournament' | 'event', slug: string, objectId: string, messageId: string, reason: ReportReason, detail: string | null, token: string) => {
    const segment = kind === 'tournament' ? 'tournaments' : 'events';
    return request<{ id: string }>(`/api/clubs/${slug}/${segment}/${objectId}/group-chat/messages/${messageId}/report`,
      { method: 'POST', body: JSON.stringify({ reason, detail }) }, token);
  },

  getVapidPublicKey: () => request<{ publicKey: string | null }>('/api/push/vapid-public-key'),
  savePushSubscription: (sub: unknown, token: string) =>
    request<{ ok: boolean }>('/api/me/push-subscriptions', { method: 'POST', body: JSON.stringify(sub) }, token),
  deletePushSubscription: (endpoint: string, token: string) =>
    request<{ ok: boolean }>('/api/me/push-subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) }, token),
};
