// Appels de l'API — platform. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { BASE_URL, authHeader, request } from './client';
import { Sport, SportCatalogBody, FftRankingStatus, FftFetchReport, FftCsvRow, ReportStatus, MessageReportRow, PlatformStats, PlatformClub, ProspectStatus, ProspectMails, ProspectSendOutcome, ProspectSendReport, ProspectRow, ProspectCardBody, ProspectDemoInput, ProspectCampaignState, ProspectsPayload, ImpersonationTarget, StartImpersonationResponse, PlatformClubDetail, PlatformUsageStats, CreateClubByPlatformBody, OwnerCandidate } from './types';

export const platformApi = {
  // --- Plateforme (super-admin) ---
  platformStats: (token: string) => request<PlatformStats>('/api/platform/stats', {}, token),

  platformListReports: (token: string, status?: ReportStatus) =>
    request<{ items: MessageReportRow[] }>(`/api/platform/moderation/reports${status ? `?status=${status}` : ''}`, {}, token),
  platformResolveReport: (reportId: string, action: 'DELETE' | 'REJECT', token: string) =>
    request<MessageReportRow>(`/api/platform/moderation/reports/${reportId}/resolve`,
      { method: 'POST', body: JSON.stringify({ action }) }, token),
  platformReportImage: async (reportId: string, token: string): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/api/platform/moderation/reports/${reportId}/image`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },

  platformClubs: (token: string) => request<PlatformClub[]>('/api/platform/clubs', {}, token),

  platformSetClubStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', token: string) =>
    request<{ id: string; status: 'ACTIVE' | 'SUSPENDED' }>(`/api/platform/clubs/${id}`, {
      method: 'PATCH', body: JSON.stringify({ status }),
    }, token),

  platformChangeClubSlug: (id: string, slug: string, token: string) =>
    request<{ id: string; slug: string; name: string }>(`/api/platform/clubs/${id}/slug`, {
      method: 'POST', body: JSON.stringify({ slug }),
    }, token),

  platformClubDetail: (id: string, token: string) =>
    request<PlatformClubDetail>(`/api/platform/clubs/${id}`, {}, token),

  platformRecountActiveMembers: (id: string, token: string) =>
    request<{ id: string; activeMemberCount: number; observedTier: number }>(
      `/api/platform/clubs/${id}/billing/recount`, { method: 'POST' }, token),

  platformUsageStats: (token: string) =>
    request<PlatformUsageStats>('/api/platform/stats/usage', {}, token),

  platformCreateClub: (body: CreateClubByPlatformBody, token: string) =>
    request<{ club: { id: string; slug: string; name: string }; owner: { id: string; email: string } }>(
      '/api/platform/clubs', { method: 'POST', body: JSON.stringify(body) }, token),

  /** Le compte derrière une adresse, s'il existe — contrôle d'identité avant rattachement. */
  platformLookupOwner: (email: string, token: string) =>
    request<OwnerCandidate>(`/api/platform/users/lookup?email=${encodeURIComponent(email)}`, {}, token),

  // --- Prospection (campagne d'ouverture) ---
  platformProspects: (token: string) =>
    request<ProspectsPayload>('/api/platform/prospects', {}, token),

  platformImportProspects: (
    rows: Array<{
      name: string; email: string; city?: string; region?: string;
      /** Colonnes facultatives du carnet — un fichier à trois colonnes s'importe à l'identique. */
      contactName?: string; contactPhone?: string;
    }>,
    source: string, token: string,
  ) => request<{ created: number; excluded: number; duplicates: number }>(
    '/api/platform/prospects/import', { method: 'POST', body: JSON.stringify({ rows, source }) }, token),

  platformSetCampaign: (action: 'start' | 'pause', token: string) =>
    request<ProspectCampaignState>('/api/platform/prospects/campaign',
      { method: 'POST', body: JSON.stringify({ action }) }, token),

  /**
   * Envoie un lot de mails de prospection, tout de suite. ⚠️ Passe outre la pause de la
   * cadence (`running` n'arme que le cron), jamais la suspension pour rejets en série.
   */
  platformSendProspects: (count: number, token: string) =>
    request<ProspectSendReport>('/api/platform/prospects/send',
      { method: 'POST', body: JSON.stringify({ count }) }, token),

  /**
   * Envoi CIBLÉ à un prospect précis (le premier email ou la relance), en ignorant l'ordre de
   * la file — le geste chirurgical qui complète `platformSendProspects`.
   */
  platformSendProspectTo: (id: string, kind: 'FIRST' | 'FOLLOW_UP', token: string) =>
    request<{ outcome: ProspectSendOutcome }>(`/api/platform/prospects/${id}/send`,
      { method: 'POST', body: JSON.stringify({ kind }) }, token),

  /**
   * Les deux lettres de ce prospect, telles qu'elles partiraient maintenant. ⚠️ Lecture pure :
   * consulter un mail n'en envoie aucun et ne consomme pas le quota du jour.
   */
  platformProspectMails: (id: string, token: string) =>
    request<ProspectMails>(`/api/platform/prospects/${id}/mails`, {}, token),

  platformUpdateProspect: (
    id: string, body: { status?: ProspectStatus } | { letter: 'OPENING' | 'LONG' } | ProspectCardBody, token: string,
  ) => request<ProspectRow>(`/api/platform/prospects/${id}`,
    { method: 'PATCH', body: JSON.stringify(body) }, token),

  // --- Démonstration préparée à l'enseigne d'un prospect ---
  platformPrepareDemo: (prospectId: string, fiche: ProspectDemoInput, token: string) =>
    request<{ clubId: string; slug: string; ownerEmail: string; playerEmail: string }>(
      `/api/platform/prospects/${prospectId}/demo`,
      { method: 'POST', body: JSON.stringify(fiche) }, token),

  platformRemoveDemo: (prospectId: string, token: string) =>
    request<{ ok: true }>(`/api/platform/prospects/${prospectId}/demo`, { method: 'DELETE' }, token),

  platformConvertDemo: (prospectId: string, ownerEmail: string, token: string) =>
    request<{ slug: string }>(`/api/platform/prospects/${prospectId}/demo/convert`,
      { method: 'POST', body: JSON.stringify({ ownerEmail }) }, token),

  /** Remet un club de démonstration à neuf. Clé par SLUG : le club vitrine `demo` n'appartient
   *  à aucun prospect. Lent (~40 s) — l'appelant doit afficher un état d'attente. */
  platformResetDemo: (slug: string, token: string) =>
    request<{ ok: true }>(`/api/platform/demo-clubs/${slug}/reset`, { method: 'POST' }, token),

  /** Envoi du logo d'un club (super-admin). Rend aussi une teinte proposée. */
  platformUploadClubLogo: async (clubId: string, file: File, token: string) => {
    const form = new FormData();
    form.append('logo', file);
    // ⚠️ Pas de `Content-Type` posé à la main : le navigateur doit écrire lui-même la
    // frontière multipart, qu'on ne connaît pas.
    const res = await fetch(`${BASE_URL}/api/platform/clubs/${clubId}/logo`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) throw new Error(String(res.status));
    return res.json() as Promise<{ logoUrl: string; suggestedAccent: string | null }>;
  },

  platformSearchImpersonationTargets: (clubId: string, q: string, token: string) =>
    request<{ items: ImpersonationTarget[] }>(
      `/api/platform/clubs/${clubId}/impersonation-targets?q=${encodeURIComponent(q)}`, {}, token),

  platformStartImpersonation: (clubId: string, targetUserId: string, reason: string | undefined, token: string) =>
    request<StartImpersonationResponse>(`/api/platform/clubs/${clubId}/impersonate`, {
      method: 'POST', body: JSON.stringify({ targetUserId, reason }),
    }, token),

  endImpersonation: (sessionId: string, token: string) =>
    request<{ endedAt: string }>(`/api/impersonation/${sessionId}/end`, { method: 'POST' }, token),

  /** Qui suis-je, et suis-je en train d'emprunter une identité (bandeau super-admin). La page
   *  ne peut plus décoder le jeton : c'est le serveur qui le lit (spec 2026-09-30). */
  getSession: (token: string) =>
    request<{
      userId: string;
      impersonation: { sessionId: string; targetName: string | null; clubSlug: string | null; exp: number } | null;
    }>('/api/auth/session', {}, token),
  platformCreateSport: (body: SportCatalogBody, token: string) =>
    request<Sport>('/api/platform/sports', { method: 'POST', body: JSON.stringify(body) }, token),
  platformUpdateSport: (id: string, body: SportCatalogBody, token: string) =>
    request<Sport>(`/api/platform/sports/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  platformDeleteSport: (id: string, token: string) =>
    request<{ id: string }>(`/api/platform/sports/${id}`, { method: 'DELETE' }, token),
  platformListSports: (token: string) =>
    request<Sport[]>('/api/platform/sports', {}, token),
  platformSetSportPublished: (id: string, published: boolean, token: string) =>
    request<Sport>(`/api/platform/sports/${id}`, { method: 'PATCH', body: JSON.stringify({ published }) }, token),

  // Classement FFT (spec 2026-09-29)
  platformFftStatus: (token: string) => request<FftRankingStatus>('/api/platform/fft-rankings/status', {}, token),
  platformFftFetchNow: (token: string) =>
    request<FftFetchReport>('/api/platform/fft-rankings/fetch', { method: 'POST' }, token),
  platformFftBeginImport: (body: { month: string; sex: 'MALE' | 'FEMALE'; total: number; exportedAt: string | null; sourceLabel: string }, token: string) =>
    request<{ id: string }>('/api/platform/fft-rankings/imports', { method: 'POST', body: JSON.stringify(body) }, token),
  platformFftAppendRows: (importId: string, rows: FftCsvRow[], token: string) =>
    request<{ added: number }>(`/api/platform/fft-rankings/imports/${importId}/rows`, { method: 'POST', body: JSON.stringify({ rows }) }, token),
  platformFftCompleteImport: (importId: string, token: string) =>
    request<{ rowCount: number }>(`/api/platform/fft-rankings/imports/${importId}/complete`, { method: 'POST' }, token),
};
