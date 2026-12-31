// Appels de l'API — clubAdmin. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import type { MemberImportRow } from '../admin/membersImport';
import type { OccupancyPayload, MembersPayload, RevenuePayload } from '../admin/insights';
import { BASE_URL, authHeader, request } from './client';
import { ClubBroadcastItem, AdminEmailSummary, EmailDraft, AdminEmailDetail, FftRankingState, ReservationPlayers, Member, MemberNote, MemberHistory, CreateMemberBody, UpdateMemberBody, Reservation, OpenMatchGender, ClubAdminDetail, OnboardingStatus, ClubPageKind, PublicClubPage, PublicClubFaq, AdminClubPage, AdminFaqItem, PutPageBody, FaqItemBody, AdminSocleFaqEntry, UpdateClubBody, AdminClubSport, SportsBatchItem, AdminResource, CreateResourceBody, UpdateResourceBody, AdminReservationFilters, CreateReservationBody, CreateReservationResult, RescheduleReservationBody, VoucherStatus, Payment, Refund, AddPaymentBody, SubscriptionStatus, SubscriptionPlan, Subscription, CreateSubscriptionPlanBody, UpdateSubscriptionPlanBody, SellSubscriptionBody, SubscriptionOverview, RenewSubscriptionBody, ChangeSubscriptionBody, PackageTemplate, Promotion, CreatePromotionBody, UpdatePromotionBody, MemberPackage, ActiveMemberPackage, CaissePayment, CaisseSummary, MonthlySummary, CashSessionDay, CashSessionEvent, AccountingCommitments, SellPackageBody, RechargePackageBody, AdjustPackageBody, CreatePackageTemplateBody, UpdatePackageTemplateBody, PreRegistration, AdminPreRegistration, ReservationType, ClubReservation, ClubReservationsResponse, MyRating, AdminMemberLevel, ReportStatus, SupportTicketCategory, MessageReportRow, ExclusionPeriod, PlatformFeeStatement, LessonStudent, Coach, CreateSeriesBody, SeriesPreviewPlan, SeriesPreview, CreateSeriesResult, ClubReferee, AccessArea, AccessSettings, SaveAccessSettingsBody } from './types';

export const clubAdminApi = {
  // --- Stripe Connect (admin) ---
  initiateStripeConnect: (clubId: string, body: { refreshUrl: string; returnUrl: string }, token: string) =>
    request<{ url: string }>(`/api/clubs/${clubId}/admin/stripe/connect`, {
      method: 'POST',
      body: JSON.stringify(body),
    }, token),

  getStripeStatus: (clubId: string, token: string) =>
    request<{ stripeAccountStatus: string }>(`/api/clubs/${clubId}/admin/stripe/status`, {}, token),

  getStripeLoginLink: (clubId: string, token: string) =>
    request<{ url: string }>(`/api/clubs/${clubId}/admin/stripe/login-link`, {}, token),

  disconnectStripe: (clubId: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/stripe/disconnect`, { method: 'POST' }, token),

  // --- Code de porte (gérant) ---
  adminGetAccess: (clubId: string, token: string) =>
    request<AccessSettings>(`/api/clubs/${clubId}/admin/access`, {}, token),
  adminSaveAccess: (clubId: string, body: SaveAccessSettingsBody, token: string) =>
    request<AccessSettings>(`/api/clubs/${clubId}/admin/access`, { method: 'PUT', body: JSON.stringify(body) }, token),
  adminAccessAreas: (clubId: string, body: { neopLogin?: string; neopPassword?: string }, token: string) =>
    request<{ areas: AccessArea[] }>(`/api/clubs/${clubId}/admin/access/areas`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminTestDoor: (clubId: string, areaId: string, token: string) =>
    request<{ code: string; until: string }>(`/api/clubs/${clubId}/admin/access/test`, { method: 'POST', body: JSON.stringify({ areaId }) }, token),
  adminRetryAccess: (clubId: string, reservationId: string, token: string) =>
    request<AccessSettings>(`/api/clubs/${clubId}/admin/access/retry`, { method: 'POST', body: JSON.stringify({ reservationId }) }, token),

  // --- No-show (admin) ---
  /** Absences facturables des N derniers jours (détection) : combien, et à partir de quand. */
  adminNoShowBacklog: (clubId: string, token: string, days?: number) =>
    request<{ count: number; oldestDate: string | null }>(
      `/api/clubs/${clubId}/admin/reservations/no-show-backlog${days ? `?days=${days}` : ''}`,
      {},
      token,
    ),
  /** Récidive : nombre de no-show déjà facturés à l'organisateur de cette résa, et quand. */
  getNoShowPreview: (clubId: string, reservationId: string, token: string) =>
    request<{ previousCount: number; lastChargedAt: string | null }>(
      `/api/clubs/${clubId}/admin/reservations/${reservationId}/no-show-preview`,
      {},
      token,
    ),
  chargeNoShow: (
    clubId: string,
    reservationId: string,
    body: { amount: number; note?: string },
    token: string,
  ) =>
    request<{ paymentId: string; stripePaymentIntentId: string }>(
      `/api/clubs/${clubId}/admin/reservations/${reservationId}/no-show-charge`,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  cancelReservation: (reservationId: string, token: string) =>
    request<Reservation>(`/api/reservations/${reservationId}`, { method: 'DELETE' }, token),

  getReservationPlayers: (reservationId: string, token: string) =>
    request<ReservationPlayers>(`/api/reservations/${reservationId}/players`, {}, token),
  /** `place` = le « + » tapé sur le mini-terrain. ⚠️ Sur une partie GENRÉE c'est une règle, pas
   *  une préférence : le serveur juge le sexe de l'arrivant SUR CETTE ÉQUIPE et refuse
   *  (`GENDER_TEAM_FULL`) plutôt que de le placer en face. */
  addReservationPlayer: (reservationId: string, memberUserId: string, token: string, place?: { team?: 1 | 2; slot?: number }) =>
    request<ReservationPlayers>(`/api/reservations/${reservationId}/players`, { method: 'POST', body: JSON.stringify({ memberUserId, ...place }) }, token),
  removeReservationPlayer: (reservationId: string, participantId: string, token: string) =>
    request<ReservationPlayers>(`/api/reservations/${reservationId}/players/${participantId}`, { method: 'DELETE' }, token),
  setReservationTeams: (reservationId: string, teams: Record<string, 1 | 2>, token: string, slots?: Record<string, number>) =>
    request<ReservationPlayers>(`/api/reservations/${reservationId}/teams`, { method: 'POST', body: JSON.stringify({ teams, slots }) }, token),
  /** « Je change de côté » : place visée DANS MON ÉQUIPE (0 = G, 1 = D). Le serveur recompose
   *  les maps complètes et échange avec le partenaire si la place est prise — l'équipe ne bouge
   *  jamais, contrairement à `setReservationTeams` (réservé à l'organisateur). */
  setMyReservationSlot: (reservationId: string, slot: number, token: string) =>
    request<{ id: string }>(`/api/reservations/${reservationId}/my-slot`, { method: 'POST', body: JSON.stringify({ slot }) }, token),
  setReservationVisibility: (
    reservationId: string,
    visibility: 'PRIVATE' | 'PUBLIC',
    token: string,
    opts?: { targetLevelMin?: number | null; targetLevelMax?: number | null; competitive?: boolean; matchGender?: OpenMatchGender | null },
  ) =>
    request<{ id: string; visibility: 'PRIVATE' | 'PUBLIC'; targetLevelMin: number | null; targetLevelMax: number | null; competitive: boolean; matchGender: OpenMatchGender | null }>(
      `/api/reservations/${reservationId}/visibility`,
      { method: 'POST', body: JSON.stringify({ visibility, ...opts }) },
      token,
    ),

  // --- Back-office club (scopé par clubId) ---
  adminGetClub: (clubId: string, token: string) =>
    request<ClubAdminDetail>(`/api/clubs/${clubId}/admin`, {}, token),

  adminGetOnboardingStatus: (clubId: string, token: string) =>
    request<OnboardingStatus>(`/api/clubs/${clubId}/admin/onboarding-status`, {}, token),

  adminListReports: (clubId: string, token: string, status?: ReportStatus) =>
    request<{ items: MessageReportRow[] }>(`/api/clubs/${clubId}/admin/moderation/reports${status ? `?status=${status}` : ''}`, {}, token),
  adminResolveReport: (clubId: string, reportId: string, action: 'DELETE' | 'REJECT', token: string) =>
    request<MessageReportRow>(`/api/clubs/${clubId}/admin/moderation/reports/${reportId}/resolve`,
      { method: 'POST', body: JSON.stringify({ action }) }, token),

  /** Ticket de support club → Palova. Toujours en multipart (FormData), même patron que
   *  sendContactMessage — un seul chemin d'envoi, avec ou sans pièce jointe. */
  adminCreateSupportTicket: async (
    clubId: string,
    body: { category: SupportTicketCategory; subject: string; description: string; files?: File[] },
    token: string,
  ): Promise<{ number: number | null }> => {
    const form = new FormData();
    form.append('category', body.category);
    form.append('subject', body.subject);
    form.append('description', body.description);
    (body.files ?? []).forEach((f) => form.append('files', f));
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/support/tickets`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ number: number | null }>;
  },

  // --- Relevé des frais de réservation en ligne Palova ---
  adminGetPlatformFees: (clubId: string, month: string | undefined, token: string) =>
    request<PlatformFeeStatement>(
      `/api/clubs/${clubId}/admin/platform-fees${month ? `?month=${encodeURIComponent(month)}` : ''}`, {}, token,
    ),

  /** Facture PDF des frais d'un mois clos. */
  adminPlatformFeeInvoice: async (clubId: string, month: string, token: string): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/platform-fees/invoices/${encodeURIComponent(month)}`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },

  adminGetMembers: (clubId: string, token: string) =>
    request<Member[]>(`/api/clubs/${clubId}/admin/members`, {}, token),

  adminAddMemberByEmail: (clubId: string, email: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/members`, { method: 'POST', body: JSON.stringify({ email }) }, token),

  // `member` = ligne membre déjà prête (le back la construit lui-même) : les appelants n'ont
  // plus besoin d'un `adminGetMembers` complet pour retrouver le membre qu'ils viennent de créer.
  adminCreateMember: (clubId: string, body: CreateMemberBody, token: string) =>
    request<{ tempPassword: string | null; existed: boolean; userId: string; member: Member }>(`/api/clubs/${clubId}/admin/members/create`, { method: 'POST', body: JSON.stringify(body) }, token),

  /**
   * Import du fichier adhérents. ⚠️ On envoie un TABLEAU de lignes, pas le fichier : le parsing
   * vit côté client (`lib/admin/membersImport.ts`, pur et testable) et le serveur revalide chaque
   * ligne — aucun téléversement à traiter, et un aperçu montrable avant d'écrire.
   */
  adminImportMembers: (clubId: string, rows: MemberImportRow[], token: string) =>
    request<{ created: number; attached: number; total: number; rejected: Array<{ line: number; name: string; reason: string }> }>(
      `/api/clubs/${clubId}/admin/members/import`, { method: 'POST', body: JSON.stringify({ rows }) }, token,
    ),

  adminUpdateMember: (clubId: string, id: string, body: UpdateMemberBody, token: string) =>
    request<Member>(`/api/clubs/${clubId}/admin/members/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  adminSetMemberBlocked: (clubId: string, id: string, blocked: boolean, token: string) =>
    request<Member>(`/api/clubs/${clubId}/admin/members/${id}/blocked`, { method: 'PATCH', body: JSON.stringify({ blocked }) }, token),

  adminRemoveMember: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/members/${id}`, { method: 'DELETE' }, token),

  adminUpdateClub: (clubId: string, body: UpdateClubBody, token: string) =>
    request<ClubAdminDetail>(`/api/clubs/${clubId}/admin`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  // Upload du logo du club en FormData. variant: 'icon' (défaut) | 'wide' | 'wide-dark'.
  uploadClubLogo: async (
    clubId: string, file: File, token: string, variant: 'icon' | 'wide' | 'wide-dark' = 'icon',
  ): Promise<{ logoUrl?: string; logoWideUrl?: string; logoWideDarkUrl?: string; warnings: string[] }> => {
    const form = new FormData();
    form.append('logo', file);
    const path = variant === 'icon' ? 'club-logo' : `club-logo/${variant}`;
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/${path}`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload échoué');
    return res.json();
  },

  // Suppression d'un logotype optionnel (l'icône n'est que remplaçable).
  deleteClubLogoVariant: async (
    clubId: string, variant: 'wide' | 'wide-dark', token: string,
  ): Promise<void> => {
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/club-logo/${variant}`, {
      method: 'DELETE', headers: authHeader(token),
    });
    if (!res.ok) throw new Error('Suppression échouée');
  },

  // Upload de la couverture du club en FormData — fetch dédié. Persiste côté serveur.
  uploadClubCover: async (clubId: string, file: File, token: string): Promise<{ coverImageUrl: string }> => {
    const form = new FormData();
    form.append('cover', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/club-cover`, {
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

  adminGetSports: (clubId: string, token: string) =>
    request<AdminClubSport[]>(`/api/clubs/${clubId}/admin/sports`, {}, token),

  adminAddSport: (clubId: string, sportId: string, token: string) =>
    request<AdminClubSport>(`/api/clubs/${clubId}/admin/sports`, { method: 'POST', body: JSON.stringify({ sportId }) }, token),

  adminUpdateClubSport: (clubId: string, clubSportId: string, durationsMin: number[], token: string) =>
    request<AdminClubSport>(`/api/clubs/${clubId}/admin/sports/${clubSportId}`, { method: 'PATCH', body: JSON.stringify({ durationsMin }) }, token),

  // Enregistrement différé (onglet Sports de /admin/settings) : `items` = uniquement les lignes modifiées.
  adminApplySportsBatch: (clubId: string, items: SportsBatchItem[], token: string, removedSportIds: string[] = []) =>
    request<AdminClubSport[]>(`/api/clubs/${clubId}/admin/sports`, { method: 'PUT', body: JSON.stringify({ items, removedSportIds }) }, token),

  adminGetResources: (clubId: string, token: string) =>
    request<AdminResource[]>(`/api/clubs/${clubId}/admin/resources`, {}, token),

  adminCreateResource: (clubId: string, body: CreateResourceBody, token: string) =>
    request<AdminResource>(`/api/clubs/${clubId}/admin/resources`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminUpdateResource: (clubId: string, id: string, body: UpdateResourceBody, token: string) =>
    request<AdminResource>(`/api/clubs/${clubId}/admin/resources/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  adminSetResourceActive: (clubId: string, id: string, isActive: boolean, token: string) =>
    request<AdminResource>(`/api/clubs/${clubId}/admin/resources/${id}/active`, { method: 'PATCH', body: JSON.stringify({ isActive }) }, token),

  adminReorderResources: (clubId: string, orderedIds: string[], token: string) =>
    request<AdminResource[]>(`/api/clubs/${clubId}/admin/resources/reorder`, { method: 'PATCH', body: JSON.stringify({ orderedIds }) }, token),

  adminDeleteResource: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/resources/${id}`, { method: 'DELETE' }, token),

  adminGetReservations: (clubId: string, filters: AdminReservationFilters, token: string) => {
    const qs = new URLSearchParams();
    if (filters.date)       qs.set('date', filters.date);
    if (filters.resourceId) qs.set('resourceId', filters.resourceId);
    if (filters.status)     qs.set('status', filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<ClubReservationsResponse>(`/api/clubs/${clubId}/admin/reservations${suffix}`, {}, token);
  },

  // Tableau de bord, étage « Votre club ». ⚠️ Un appel PAR BLOC : la carte d'occupation est la
  // requête lourde et ne doit pas retarder les autres, et un bloc en panne n'éteint pas la page.
  adminGetOccupancyInsights: (clubId: string, token: string) =>
    request<OccupancyPayload>(`/api/clubs/${clubId}/admin/insights/occupancy`, {}, token),

  adminGetMembersInsights: (clubId: string, token: string) =>
    request<MembersPayload>(`/api/clubs/${clubId}/admin/insights/members`, {}, token),

  // ⚠️ Gérant/admin seulement côté serveur : ne l'appeler que si le lecteur en est un,
  // sinon il récolte un 403 à chaque ouverture du tableau de bord.
  adminGetRevenueInsights: (clubId: string, token: string) =>
    request<RevenuePayload>(`/api/clubs/${clubId}/admin/insights/revenue`, {}, token),

  adminCancelReservation: (clubId: string, reservationId: string, token: string) =>
    request<Reservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}`, { method: 'DELETE' }, token),

  adminSetReservationType: (clubId: string, reservationId: string, type: ReservationType, token: string) =>
    request<Reservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}`, { method: 'PATCH', body: JSON.stringify({ type }) }, token),

  adminCreateReservation: (clubId: string, body: CreateReservationBody, token: string) =>
    request<CreateReservationResult>(`/api/clubs/${clubId}/admin/reservations`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminRescheduleReservation: (clubId: string, reservationId: string, body: RescheduleReservationBody, token: string) =>
    request<Reservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/schedule`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  adminAddPayment: (clubId: string, reservationId: string, body: AddPaymentBody, token: string) =>
    request<Payment>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/payments`, { method: 'POST', body: JSON.stringify(body) }, token),

  // Balayage automatique (Caisse/Planning) : couvre par abonnement les places non réglées du jour.
  adminAutoApplySubscriptions: (clubId: string, date: string, token: string) =>
    request<{ applied: number }>(`/api/clubs/${clubId}/admin/reservations/auto-apply-subscriptions`, { method: 'POST', body: JSON.stringify({ date }) }, token),

  adminAssignReservationMember: (clubId: string, reservationId: string, memberUserId: string, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/member`, { method: 'PATCH', body: JSON.stringify({ memberUserId }) }, token),

  adminAddReservationParticipant: (clubId: string, reservationId: string, memberUserId: string, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/participants`, { method: 'POST', body: JSON.stringify({ memberUserId }) }, token),

  adminRemoveReservationParticipant: (clubId: string, reservationId: string, participantId: string, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/participants/${participantId}`, { method: 'DELETE' }, token),

  // Remplace un participant par un autre membre, en une fois (recalcule les parts).
  adminChangeReservationParticipant: (clubId: string, reservationId: string, participantId: string, memberUserId: string, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/participants/${participantId}`, { method: 'PATCH', body: JSON.stringify({ memberUserId }) }, token),

  // Variantes « créer un joueur puis l'associer » — un seul aller-retour réseau (le serveur crée
  // le membre ET l'associe dans la même requête ; `ClubReservation.createdMember` porte le résultat
  // de la création). Avant, le client faisait `adminCreateMember` puis un `adminGetMembers` complet
  // pour retrouver l'id créé, puis l'appel d'association : 3 allers-retours au lieu d'1.
  adminAssignReservationMemberNew: (clubId: string, reservationId: string, newMember: CreateMemberBody, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/member`, { method: 'PATCH', body: JSON.stringify({ newMember }) }, token),

  adminAddReservationParticipantNew: (clubId: string, reservationId: string, newMember: CreateMemberBody, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/participants`, { method: 'POST', body: JSON.stringify({ newMember }) }, token),

  adminChangeReservationParticipantNew: (clubId: string, reservationId: string, participantId: string, newMember: CreateMemberBody, token: string) =>
    request<ClubReservation>(`/api/clubs/${clubId}/admin/reservations/${reservationId}/participants/${participantId}`, { method: 'PATCH', body: JSON.stringify({ newMember }) }, token),

  // --- Abonnements (admin) ---
  adminGetSubscriptionPlans: (clubId: string, token: string) =>
    request<SubscriptionPlan[]>(`/api/clubs/${clubId}/admin/subscription-plans`, {}, token),
  adminCreateSubscriptionPlan: (clubId: string, body: CreateSubscriptionPlanBody, token: string) =>
    request<SubscriptionPlan>(`/api/clubs/${clubId}/admin/subscription-plans`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdateSubscriptionPlan: (clubId: string, id: string, body: UpdateSubscriptionPlanBody, token: string) =>
    request<SubscriptionPlan>(`/api/clubs/${clubId}/admin/subscription-plans/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  /** Upload de l'affiche d'un abonnement : fetch dédié (FormData), pattern uploadMyAvatar. */
  adminUploadSubscriptionPlanImage: async (clubId: string, id: string, file: File, token: string): Promise<SubscriptionPlan> => {
    const form = new FormData();
    form.append('image', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/subscription-plans/${id}/image`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<SubscriptionPlan>;
  },
  adminGetMemberSubscriptions: (clubId: string, userId: string, token: string) =>
    request<Subscription[]>(`/api/clubs/${clubId}/admin/members/${userId}/subscriptions`, {}, token),
  adminSellSubscription: (clubId: string, userId: string, body: SellSubscriptionBody, token: string) =>
    request<{ subscription: Subscription; payment: Payment }>(`/api/clubs/${clubId}/admin/members/${userId}/subscriptions`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminGetSubscriptionOverview: (clubId: string, token: string) =>
    request<SubscriptionOverview>(`/api/clubs/${clubId}/admin/subscriptions/overview`, {}, token),
  adminRenewSubscription: (clubId: string, id: string, body: RenewSubscriptionBody, token: string) =>
    request<{ subscription: Subscription; payment: Payment }>(`/api/clubs/${clubId}/admin/subscriptions/${id}/renew`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminChangeSubscription: (clubId: string, id: string, body: ChangeSubscriptionBody, token: string) =>
    request<{ subscription: Subscription; payment: Payment }>(`/api/clubs/${clubId}/admin/subscriptions/${id}/change`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminCancelSubscription: (clubId: string, id: string, token: string) =>
    request<{ id: string; status: SubscriptionStatus }>(`/api/clubs/${clubId}/admin/subscriptions/${id}/cancel`, { method: 'POST' }, token),
  /** Arrêt PROGRAMMÉ : les droits restent ouverts jusqu'à `cancelAt`. Remplace la résiliation
   *  immédiate comme geste normal. Le serveur refuse (409 COMMITMENT_NOT_ENDED) une date
   *  antérieure à la fin d'engagement, sauf pour un OWNER/ADMIN. */
  adminScheduleCancelSubscription: (clubId: string, id: string, cancelAt: string, token: string) =>
    request<{ id: string; cancelAt: string | null }>(`/api/clubs/${clubId}/admin/subscriptions/${id}/schedule-cancel`,
      { method: 'POST', body: JSON.stringify({ cancelAt }) }, token),

  // --- Offres prépayées & caisse ---
  adminGetPackageTemplates: (clubId: string, token: string) =>
    request<PackageTemplate[]>(`/api/clubs/${clubId}/admin/packages/templates`, {}, token),

  adminCreatePackageTemplate: (clubId: string, body: CreatePackageTemplateBody, token: string) =>
    request<PackageTemplate>(`/api/clubs/${clubId}/admin/packages/templates`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminUpdatePackageTemplate: (clubId: string, id: string, body: UpdatePackageTemplateBody, token: string) =>
    request<PackageTemplate>(`/api/clubs/${clubId}/admin/packages/templates/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  /** Upload de l'affiche d'une offre prépayée : fetch dédié (FormData), pattern uploadMyAvatar. */
  adminUploadPackageTemplateImage: async (clubId: string, id: string, file: File, token: string): Promise<PackageTemplate> => {
    const form = new FormData();
    form.append('image', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/packages/templates/${id}/image`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<PackageTemplate>;
  },

  adminGetMemberPackages: (clubId: string, userId: string, token: string) =>
    request<MemberPackage[]>(`/api/clubs/${clubId}/admin/members/${userId}/packages`, {}, token),

  adminGetActivePackages: (clubId: string, token: string) =>
    request<ActiveMemberPackage[]>(`/api/clubs/${clubId}/admin/packages/active`, {}, token),

  adminGetMemberHistory: (clubId: string, userId: string, token: string) =>
    request<MemberHistory>(`/api/clubs/${clubId}/admin/members/${userId}/history`, {}, token),

  adminGetMemberNotes: (clubId: string, userId: string, token: string) =>
    request<MemberNote[]>(`/api/clubs/${clubId}/admin/members/${userId}/notes`, {}, token),

  adminAddMemberNote: (clubId: string, userId: string, body: string, token: string) =>
    request<MemberNote>(`/api/clubs/${clubId}/admin/members/${userId}/notes`, { method: 'POST', body: JSON.stringify({ body }) }, token),

  adminDeleteMemberNote: (clubId: string, userId: string, noteId: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/members/${userId}/notes/${noteId}`, { method: 'DELETE' }, token),

  adminSetMemberWatch: (clubId: string, userId: string, watch: boolean, token: string) =>
    request<{ userId: string; watch: boolean }>(`/api/clubs/${clubId}/admin/members/${userId}/watch`, { method: 'PATCH', body: JSON.stringify({ watch }) }, token),

  adminSetMemberStaffRole: (clubId: string, userId: string, role: 'ADMIN' | 'STAFF' | null, token: string) =>
    request<{ userId: string; staffRole: 'ADMIN' | 'STAFF' | null }>(`/api/clubs/${clubId}/admin/members/${userId}/staff-role`, { method: 'PATCH', body: JSON.stringify({ role }) }, token),

  adminSetMemberCoach: (clubId: string, userId: string, isCoach: boolean, token: string) =>
    request<{ userId: string; isCoach: boolean }>(`/api/clubs/${clubId}/admin/members/${userId}/coach`, { method: 'PATCH', body: JSON.stringify({ isCoach }) }, token),

  // Facette juge-arbitre d'un membre (attribution ADMIN+) + vivier des J/A du club (lecture seule,
  // STAFF : il alimente le picker de J/A d'un tournoi, dont l'édition est ouverte au STAFF).
  adminSetMemberReferee: (clubId: string, userId: string, isReferee: boolean, token: string) =>
    request<{ userId: string; isReferee: boolean }>(`/api/clubs/${clubId}/admin/members/${userId}/referee`, { method: 'PATCH', body: JSON.stringify({ isReferee }) }, token),
  adminGetReferees: (clubId: string, token: string) =>
    request<ClubReferee[]>(`/api/clubs/${clubId}/admin/referees`, {}, token),
  adminSetMemberOrganizer: (clubId: string, userId: string, isOrganizer: boolean, token: string) =>
    request<{ userId: string; isOrganizer: boolean }>(`/api/clubs/${clubId}/admin/members/${userId}/organizer`, {
      method: 'PATCH', body: JSON.stringify({ isOrganizer }),
    }, token),
  adminGetOrganizers: (clubId: string, token: string) =>
    request<ClubReferee[]>(`/api/clubs/${clubId}/admin/organizers`, {}, token),

  // --- Pré-inscriptions (preRegistration.service)
  preRegisterPlan: (slug: string, planId: string, comment: string | null, token: string) =>
    request<PreRegistration>(`/api/clubs/${encodeURIComponent(slug)}/offers/plans/${planId}/pre-register`, { method: 'POST', body: JSON.stringify({ comment }) }, token),
  preRegisterPackage: (slug: string, templateId: string, comment: string | null, token: string) =>
    request<PreRegistration>(`/api/clubs/${encodeURIComponent(slug)}/offers/packages/${templateId}/pre-register`, { method: 'POST', body: JSON.stringify({ comment }) }, token),
  getMyPreRegistrations: (slug: string, token: string) =>
    request<PreRegistration[]>(`/api/clubs/${encodeURIComponent(slug)}/me/pre-registrations`, {}, token),
  cancelMyPreRegistration: (slug: string, id: string, token: string) =>
    request<PreRegistration>(`/api/clubs/${encodeURIComponent(slug)}/me/pre-registrations/${id}/cancel`, { method: 'POST' }, token),
  adminListPreRegistrations: (clubId: string, token: string) =>
    request<AdminPreRegistration[]>(`/api/clubs/${clubId}/admin/pre-registrations`, {}, token),
  adminAcceptPreRegistration: (clubId: string, id: string, token: string) =>
    request<PreRegistration>(`/api/clubs/${clubId}/admin/pre-registrations/${id}/accept`, { method: 'POST' }, token),
  adminRefusePreRegistration: (clubId: string, id: string, note: string | null, token: string) =>
    request<PreRegistration>(`/api/clubs/${clubId}/admin/pre-registrations/${id}/refuse`, { method: 'POST', body: JSON.stringify({ note }) }, token),
  adminSellPackage: (clubId: string, userId: string, body: SellPackageBody, token: string) =>
    request<{ package: MemberPackage; payment: Payment }>(`/api/clubs/${clubId}/admin/members/${userId}/packages`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminRechargePackage: (clubId: string, userId: string, packageId: string, body: RechargePackageBody, token: string) =>
    request<{ package: MemberPackage; payment: Payment }>(`/api/clubs/${clubId}/admin/members/${userId}/packages/${packageId}/recharge`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminAdjustPackage: (clubId: string, userId: string, packageId: string, body: AdjustPackageBody, token: string) =>
    request<{ package: MemberPackage }>(`/api/clubs/${clubId}/admin/members/${userId}/packages/${packageId}/adjust`, { method: 'POST', body: JSON.stringify(body) }, token),

  // --- Promotions datées ---
  adminGetPromotions: (clubId: string, token: string) =>
    request<Promotion[]>(`/api/clubs/${clubId}/admin/promotions`, {}, token),
  adminCreatePromotion: (clubId: string, body: CreatePromotionBody, token: string) =>
    request<Promotion>(`/api/clubs/${clubId}/admin/promotions`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdatePromotion: (clubId: string, id: string, body: UpdatePromotionBody, token: string) =>
    request<Promotion>(`/api/clubs/${clubId}/admin/promotions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminDeletePromotion: (clubId: string, id: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/promotions/${id}`, { method: 'DELETE' }, token),

  // --- Override admin du niveau (réservé ADMIN/OWNER) ---
  // Fiche niveau d'un membre : niveaux courants par sport + historique des corrections.
  adminGetMemberFftRanking: (clubId: string, userId: string, token: string) =>
    request<FftRankingState>(`/api/clubs/${clubId}/admin/members/${userId}/fft-ranking`, {}, token),
  adminConfirmMemberFftRanking: (clubId: string, userId: string, league: string, token: string, nameKey?: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/members/${userId}/fft-ranking/confirm`, { method: 'POST', body: JSON.stringify({ league, nameKey }) }, token),
  adminRejectMemberFftRanking: (clubId: string, userId: string, league: string, token: string, nameKey?: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/members/${userId}/fft-ranking/reject`, { method: 'POST', body: JSON.stringify({ league, nameKey }) }, token),

  adminGetMemberLevel: (clubId: string, userId: string, token: string) =>
    request<AdminMemberLevel>(`/api/clubs/${clubId}/admin/members/${userId}/level`, {}, token),

  // Corrige le niveau (0–8) d'un membre pour un sport ; renvoie l'affichage du niveau mis à jour.
  adminSetMemberLevel: (clubId: string, userId: string, body: { sportKey: string; level: number; reason?: string }, token: string) =>
    request<MyRating>(`/api/clubs/${clubId}/admin/members/${userId}/level`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminGetCaisse: (clubId: string, date: string, token: string) =>
    request<CaisseSummary>(`/api/clubs/${clubId}/admin/caisse?date=${date}`, {}, token),

  adminGetVouchers: (clubId: string, status: VoucherStatus | '', token: string) =>
    request<CaissePayment[]>(`/api/clubs/${clubId}/admin/caisse/vouchers${status ? `?status=${status}` : ''}`, {}, token),

  adminSetVoucherStatus: (clubId: string, paymentId: string, status: VoucherStatus, token: string) =>
    request<Payment>(`/api/clubs/${clubId}/admin/payments/${paymentId}/voucher`, { method: 'PATCH', body: JSON.stringify({ status }) }, token),

  refundPayment: (clubId: string, paymentId: string, body: { amount: number; reason?: string; method?: string }, token: string) =>
    request<Refund>(`/api/clubs/${clubId}/admin/payments/${paymentId}/refunds`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminAccountingSummary: (clubId: string, year: number, month: number, token: string) =>
    request<MonthlySummary>(`/api/clubs/${clubId}/admin/accounting/summary?year=${year}&month=${month}`, {}, token),

  adminCashSession: (clubId: string, date: string, token: string) =>
    request<CashSessionDay>(`/api/clubs/${clubId}/admin/cash-session?date=${date}`, {}, token),

  adminCashHistory: (clubId: string, date: string, token: string, cursor?: string) =>
    request<{ items: CashSessionEvent[]; nextCursor: string | null }>(`/api/clubs/${clubId}/admin/cash-session/history?date=${date}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {}, token),

  adminVoucherPage: (clubId: string, token: string, cursor?: string) =>
    request<{ items: CaissePayment[]; nextCursor: string | null }>(`/api/clubs/${clubId}/admin/caisse/vouchers/page?status=PENDING_REIMBURSEMENT${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {}, token),

  adminOpenCashSession: (clubId: string, date: string, openingFloatCents: number, token: string, expectedVersion?: number) =>
    request<CashSessionDay>(`/api/clubs/${clubId}/admin/cash-session/open`,
      { method: 'POST', body: JSON.stringify({ date, openingFloatCents, expectedVersion }) }, token),

  adminCloseCashSession: (clubId: string, date: string, countedCashCents: number, note: string | null, token: string, expectedVersion?: number) =>
    request<CashSessionDay>(`/api/clubs/${clubId}/admin/cash-session/close`,
      { method: 'POST', body: JSON.stringify({ date, countedCashCents, note, expectedVersion }) }, token),

  adminReopenCashSession: (clubId: string, date: string, token: string, note?: string, expectedVersion?: number) =>
    request<CashSessionDay>(`/api/clubs/${clubId}/admin/cash-session/reopen`,
      { method: 'POST', body: JSON.stringify({ date, note, expectedVersion }) }, token),

  adminVatRates: (clubId: string, token: string) =>
    request<{ rates: { nature: string; rate: number }[] }>(
      `/api/clubs/${clubId}/admin/accounting/vat-rates`, {}, token),

  adminSetVatRates: (clubId: string, rates: { nature: string; rate: number }[], token: string) =>
    request<{ rates: { nature: string; rate: number }[] }>(
      `/api/clubs/${clubId}/admin/accounting/vat-rates`,
      { method: 'PUT', body: JSON.stringify({ rates }) }, token),

  adminAccountingCommitments: (clubId: string, token: string) =>
    request<AccountingCommitments>(`/api/clubs/${clubId}/admin/accounting/commitments`, {}, token),

  adminAccountingExport: async (
    clubId: string, from: string, to: string, token: string,
    format: 'journal' | 'recap' = 'journal',
  ): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/accounting/export?from=${from}&to=${to}&format=${format}`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },

  // --- Contenu club : pages (CGV, mentions, confidentialité, offres) & FAQ ---
  // Public
  getClubFaq: (slug: string) => request<PublicClubFaq>(`/api/clubs/${slug}/faq`),
  getClubPage: (slug: string, kind: ClubPageKind) => request<PublicClubPage>(`/api/clubs/${slug}/pages/${kind}`),

  // Back-office : pages
  adminGetPages: (clubId: string, token: string) =>
    request<AdminClubPage[]>(`/api/clubs/${clubId}/admin/pages`, {}, token),
  adminGetPageTemplate: (clubId: string, kind: ClubPageKind, token: string) =>
    request<{ bodyMarkdown: string }>(`/api/clubs/${clubId}/admin/pages/${kind}/template`, {}, token),
  adminPutPage: (clubId: string, kind: ClubPageKind, body: PutPageBody, token: string) =>
    request<AdminClubPage>(`/api/clubs/${clubId}/admin/pages/${kind}`, { method: 'PUT', body: JSON.stringify(body) }, token),

  // Back-office : FAQ
  adminGetFaq: (clubId: string, token: string) =>
    request<AdminFaqItem[]>(`/api/clubs/${clubId}/admin/faq`, {}, token),
  adminCreateFaq: (clubId: string, body: FaqItemBody, token: string) =>
    request<AdminFaqItem>(`/api/clubs/${clubId}/admin/faq`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdateFaq: (clubId: string, id: string, body: FaqItemBody, token: string) =>
    request<AdminFaqItem>(`/api/clubs/${clubId}/admin/faq/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminDeleteFaq: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/faq/${id}`, { method: 'DELETE' }, token),
  adminReorderFaq: (clubId: string, orderedIds: string[], token: string) =>
    request<AdminFaqItem[]>(`/api/clubs/${clubId}/admin/faq/reorder`, { method: 'PATCH', body: JSON.stringify({ orderedIds }) }, token),

  // Back-office : surcharge d'une réponse du socle (masquer / réécrire)
  adminGetSocleFaq: (clubId: string, token: string) =>
    request<AdminSocleFaqEntry[]>(`/api/clubs/${clubId}/admin/faq/socle`, {}, token),
  adminSetSocleOverride: (clubId: string, socleId: string, body: { answerMarkdown?: string; published?: boolean }, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/faq/socle/${socleId}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  adminClearSocleOverride: (clubId: string, socleId: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/faq/socle/${socleId}`, { method: 'DELETE' }, token),

  // --- Coachs (lecture seule : le statut coach se gère depuis adminSetMemberCoach) ---
  adminListCoaches: (clubId: string, token: string) =>
    request<Coach[]>(`/api/clubs/${clubId}/admin/coaches`, {}, token),

  /** Change le coach d'un cours existant (les élèves inscrits ne bougent pas). */
  adminSetLessonCoach: (clubId: string, lessonId: string, coachId: string, token: string) =>
    request<{ id: string; coach: { id: string; name: string; photoUrl: string | null } }>(
      `/api/clubs/${clubId}/admin/lessons/${lessonId}`, { method: 'PATCH', body: JSON.stringify({ coachId }) }, token),

  // --- Séries de réservations (back-office club) ---
  adminCreateSeries: (clubId: string, body: CreateSeriesBody, token: string) =>
    request<CreateSeriesResult>(`/api/clubs/${clubId}/admin/reservation-series`, { method: 'POST', body: JSON.stringify(body) }, token),

  /**
   * Ce que la série VA produire, date par date — sans rien écrire.
   * ⚠️ Les dates viennent du MÊME moteur que la création : un aperçu qui calculerait les
   * siennes serait le jumeau divergent de ce qu’on écrit ensuite.
   */
  adminPreviewSeries: (clubId: string, body: { resourceId: string; plan: SeriesPreviewPlan }, token: string) =>
    request<SeriesPreview>(`/api/clubs/${clubId}/admin/reservation-series/preview`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminCancelSeries: (clubId: string, id: string, token: string) =>
    request<{ cancelled: number }>(`/api/clubs/${clubId}/admin/reservation-series/${id}`, { method: 'DELETE' }, token),

  adminGetSeries: (clubId: string, id: string, token: string) =>
    request<{ excludedDates: ExclusionPeriod[] }>(`/api/clubs/${clubId}/admin/reservation-series/${id}`, {}, token),

  adminExcludeSeriesPeriod: (clubId: string, id: string, period: ExclusionPeriod, token: string) =>
    request<{ cancelled: number }>(`/api/clubs/${clubId}/admin/reservation-series/${id}/exclude`, { method: 'POST', body: JSON.stringify(period) }, token),

  // --- Élèves d'un cours (back-office club) ---
  adminListLessonStudents: (clubId: string, lessonId: string, token: string) =>
    request<LessonStudent[]>(`/api/clubs/${clubId}/admin/lessons/${lessonId}/students`, {}, token),

  adminEnrollStudent: (clubId: string, lessonId: string, userId: string, token: string) =>
    request<LessonStudent>(`/api/clubs/${clubId}/admin/lessons/${lessonId}/students`, { method: 'POST', body: JSON.stringify({ userId }) }, token),

  // Crée un joueur à la volée puis l'inscrit, en un seul aller-retour réseau.
  adminEnrollNewStudent: (clubId: string, lessonId: string, newMember: CreateMemberBody, token: string) =>
    request<LessonStudent>(`/api/clubs/${clubId}/admin/lessons/${lessonId}/students`, { method: 'POST', body: JSON.stringify({ newMember }) }, token),

  adminPromoteStudent: (clubId: string, lessonId: string, enrollId: string, token: string) =>
    request<LessonStudent>(`/api/clubs/${clubId}/admin/lessons/${lessonId}/students/${enrollId}`, { method: 'PATCH' }, token),

  adminRemoveStudent: (clubId: string, lessonId: string, enrollId: string, token: string) =>
    request<{ cancelledEnrollmentId: string; promotedEnrollmentId: string | null }>(`/api/clubs/${clubId}/admin/lessons/${lessonId}/students/${enrollId}`, { method: 'DELETE' }, token),

  // --- Broadcasts (admin) ---
  getClubBroadcasts: (clubId: string, token: string) =>
    request<{ recipientCount: number; items: ClubBroadcastItem[] }>(`/api/clubs/${clubId}/admin/broadcasts`, {}, token),
  sendClubBroadcast: (clubId: string, body: { title: string; bodyHtml: string; url?: string;
    channels?: { email: boolean; inApp: boolean; push: boolean };
    recipientUserIds?: string[]; kind?: 'INFO' | 'COMMERCIAL' }, token: string) =>
    request<{ recipientCount: number; broadcastId: string; delivery?: import('../admin/broadcast').BroadcastDelivery }>(`/api/clubs/${clubId}/admin/broadcast`, { method: 'POST', body: JSON.stringify(body) }, token),
  previewClubBroadcast: (clubId: string, body: { title: string; bodyHtml: string; url?: string; sampleUserId?: string }, token: string) =>
    request<{ html: string; subject: string; sampleName: string; sampleIsFictional: boolean }>(`/api/clubs/${clubId}/admin/broadcast/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  broadcastAudience: (clubId: string, body: { recipientUserIds?: string[]; kind: 'INFO' | 'COMMERCIAL'; channels?: import('../admin/broadcast').BroadcastChannels }, token: string) =>
    request<import('../admin/broadcast').BroadcastAudience>(
      `/api/clubs/${clubId}/admin/broadcast/audience`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminGetMemberBroadcasts: (clubId: string, userId: string, token: string) =>
    request<Array<{ id: string; title: string; kind: 'INFO' | 'COMMERCIAL'; createdAt: string }>>(
      `/api/clubs/${clubId}/admin/members/${userId}/broadcasts`, {}, token),

  // --- Emails automatiques personnalisables (admin) ---
  adminListEmails: (clubId: string, token: string) =>
    request<{ items: AdminEmailSummary[] }>(`/api/clubs/${clubId}/admin/emails`, {}, token),
  adminGetEmail: (clubId: string, type: string, token: string) =>
    request<AdminEmailDetail>(`/api/clubs/${clubId}/admin/emails/${type}`, {}, token),
  adminSaveEmail: (clubId: string, type: string, draft: EmailDraft, token: string) =>
    request<{ unknownVars: string[] }>(`/api/clubs/${clubId}/admin/emails/${type}`, { method: 'PUT', body: JSON.stringify(draft) }, token),
  adminResetEmail: (clubId: string, type: string, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/emails/${type}`, { method: 'DELETE' }, token),
  adminPreviewEmail: (clubId: string, type: string, draft: EmailDraft, token: string) =>
    request<{ subject: string; html: string }>(`/api/clubs/${clubId}/admin/emails/${type}/preview`, { method: 'POST', body: JSON.stringify(draft) }, token),
  adminTestEmail: (clubId: string, type: string, draft: EmailDraft, token: string) =>
    request<{ ok: true }>(`/api/clubs/${clubId}/admin/emails/${type}/test`, { method: 'POST', body: JSON.stringify(draft) }, token),
  /** Upload d'une image insérée dans un email personnalisé : fetch dédié (FormData). */
  adminUploadEmailImage: async (clubId: string, file: File, token: string): Promise<{ url: string }> => {
    const form = new FormData();
    form.append('image', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/emails/images`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json();
  },
};
