// Appels de l'API — clubhouse. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { BASE_URL, authHeader, request } from './client';
import { CourtGalleryItem, AdminResource, Announcement, ClubPhoto, ClubPresentation, PublicOffers, Sponsor, AnnouncementBody, SponsorBody } from './types';

export const clubhouseApi = {
  // --- Annonces & sponsors (page d'accueil club) ---
  getClubAnnouncements: (slug: string) => request<Announcement[]>(`/api/clubs/${slug}/announcements`),
  getClubSponsors: (slug: string) => request<Sponsor[]>(`/api/clubs/${slug}/sponsors`),

  adminGetAnnouncements: (clubId: string, token: string) =>
    request<Announcement[]>(`/api/clubs/${clubId}/admin/announcements`, {}, token),
  adminCreateAnnouncement: (clubId: string, body: AnnouncementBody, token: string) =>
    request<Announcement>(`/api/clubs/${clubId}/admin/announcements`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdateAnnouncement: (clubId: string, id: string, body: AnnouncementBody, token: string) =>
    request<Announcement>(`/api/clubs/${clubId}/admin/announcements/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminDeleteAnnouncement: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/announcements/${id}`, { method: 'DELETE' }, token),
  adminReorderAnnouncements: (clubId: string, orderedIds: string[], token: string) =>
    request<Announcement[]>(`/api/clubs/${clubId}/admin/announcements/reorder`, { method: 'PATCH', body: JSON.stringify({ orderedIds }) }, token),
  /** Upload de l'affiche d'une annonce : fetch dédié (FormData), pattern uploadMyAvatar. */
  adminUploadAnnouncementImage: async (clubId: string, id: string, file: File, token: string): Promise<Announcement> => {
    const form = new FormData();
    form.append('image', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/announcements/${id}/image`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<Announcement>;
  },

  // --- Club-house v2 : présentation, offres ---
  getClubPresentation: (slug: string) => request<ClubPresentation>(`/api/clubs/${encodeURIComponent(slug)}/presentation`),
  getClubOffers: (slug: string) => request<PublicOffers>(`/api/clubs/${encodeURIComponent(slug)}/offers`),
  createOfferPlanIntent: (slug: string, planId: string, token: string) =>
    request<{ clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret: string | null; type: 'payment' }>(
      `/api/clubs/${encodeURIComponent(slug)}/offers/plans/${planId}/intent`, { method: 'POST', body: JSON.stringify({ cgvAccepted: true }) }, token),
  /** Offre RECONDUITE, temps 1 : enregistrer la carte (rien n'est débité à cette étape). */
  createOfferPlanSetup: (slug: string, planId: string, token: string) =>
    request<{ clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret: string | null; type: 'setup' }>(
      `/api/clubs/${encodeURIComponent(slug)}/offers/plans/${planId}/setup`, { method: 'POST', body: JSON.stringify({}) }, token),
  /** Offre RECONDUITE, temps 2 : créer l'abonnement, qui prélève tout de suite puis chaque mois. */
  subscribeOfferPlan: (slug: string, planId: string, setupIntentId: string | undefined, token: string) =>
    request<{ id: string; expiresAt: string }>(
      `/api/clubs/${encodeURIComponent(slug)}/offers/plans/${planId}/subscribe`,
      { method: 'POST', body: JSON.stringify({ cgvAccepted: true, ...(setupIntentId ? { setupIntentId } : {}) }) }, token),
  createOfferPackageIntent: (slug: string, templateId: string, token: string) =>
    request<{ clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret: string | null; type: 'payment' }>(
      `/api/clubs/${encodeURIComponent(slug)}/offers/packages/${templateId}/intent`, { method: 'POST', body: JSON.stringify({ cgvAccepted: true }) }, token),
  confirmOfferPayment: (slug: string, stripePaymentIntentId: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${encodeURIComponent(slug)}/offers/confirm`,
      { method: 'POST', body: JSON.stringify({ stripePaymentIntentId }) }, token),
  adminGetPresentation: (clubId: string, token: string) =>
    request<ClubPresentation>(`/api/clubs/${clubId}/admin/presentation`, {}, token),
  adminUpdatePresentation: (clubId: string, body: Partial<Pick<ClubPresentation, 'presentationText' | 'contactPhone' | 'contactEmail' | 'openingHoursText' | 'foundedYear' | 'amenities' | 'customAmenities' | 'socialLinks'>>, token: string) =>
    request<ClubPresentation>(`/api/clubs/${clubId}/admin/presentation`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminUpdateClubPhoto: (clubId: string, id: string, body: { caption?: string | null; sortOrder?: number }, token: string) =>
    request<ClubPhoto>(`/api/clubs/${clubId}/admin/photos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminDeleteClubPhoto: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/photos/${id}`, { method: 'DELETE' }, token),
  /** Upload d'une photo de galerie : fetch dédié (FormData), pattern uploadMyAvatar. */
  adminAddClubPhoto: async (clubId: string, file: File, caption: string | undefined, token: string): Promise<ClubPhoto> => {
    const form = new FormData();
    form.append('photo', file);
    if (caption) form.append('caption', caption);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/photos`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<ClubPhoto>;
  },

  adminGetSponsors: (clubId: string, token: string) =>
    request<Sponsor[]>(`/api/clubs/${clubId}/admin/sponsors`, {}, token),
  adminCreateSponsor: (clubId: string, body: SponsorBody, token: string) =>
    request<Sponsor>(`/api/clubs/${clubId}/admin/sponsors`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdateSponsor: (clubId: string, id: string, body: SponsorBody, token: string) =>
    request<Sponsor>(`/api/clubs/${clubId}/admin/sponsors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  adminDeleteSponsor: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/sponsors/${id}`, { method: 'DELETE' }, token),
  // Upload du logo partenaire (multipart) → renvoie le chemin /uploads à stocker dans logoUrl.
  uploadSponsorLogo: async (clubId: string, file: File, token: string): Promise<{ logoUrl: string }> => {
    const form = new FormData();
    form.append('logo', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/sponsors/logo`, {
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

  /** Galerie « Nos installations » de la vitrine /club (terrains actifs, avec ou sans fiche). */
  listClubCourts: (slug: string) => request<CourtGalleryItem[]>(`/api/clubs/${slug}/resources`),

  /** Upload de la photo d'un terrain : fetch dédié (FormData), pattern adminUploadPackageTemplateImage. */
  adminUploadResourcePhoto: async (clubId: string, id: string, file: File, token: string): Promise<AdminResource> => {
    const form = new FormData();
    form.append('photo', file);
    const res = await fetch(`${BASE_URL}/api/clubs/${clubId}/admin/resources/${id}/photo`, {
      method: 'POST', headers: authHeader(token), body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<AdminResource>;
  },
};
