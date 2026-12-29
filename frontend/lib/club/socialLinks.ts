/**
 * Réseaux du club (« Nous suivre », page Le club). ⚠️ Miroir des clés de
 * `backend/src/services/club/presentation.service.ts` (SOCIAL_KINDS) : l'ordre y est l'ordre
 * d'affichage, et `__tests__/lib/club/socialLinks.test.ts` LIT le fichier backend pour les tenir
 * alignés. Le serveur reste seul juge de ce qui est enregistré (http(s), un lien par réseau).
 */
export const SOCIAL_KINDS = ['facebook', 'instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'tenup', 'website'] as const;
export type SocialKind = typeof SOCIAL_KINDS[number];
export interface SocialLink { kind: SocialKind; url: string }

export const SOCIAL_LABELS: Record<SocialKind, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  x: 'X',
  tenup: "Ten'Up",
  website: 'Site web',
};

export const SOCIAL_PLACEHOLDERS: Record<SocialKind, string> = {
  facebook: 'facebook.com/monclub',
  instagram: 'instagram.com/monclub',
  tiktok: 'tiktok.com/@monclub',
  youtube: 'youtube.com/@monclub',
  linkedin: 'linkedin.com/company/monclub',
  x: 'x.com/monclub',
  tenup: 'tenup.fft.fr/club/…',
  website: 'www.monclub.fr',
};

/** Brouillon d'édition (une entrée par réseau) → liste à envoyer : les champs vides partent. */
export function socialDraftToLinks(draft: Partial<Record<SocialKind, string>>): SocialLink[] {
  return SOCIAL_KINDS
    .map((kind) => ({ kind, url: (draft[kind] ?? '').trim() }))
    .filter((l) => l.url !== '');
}

/** Liste reçue → brouillon d'édition. */
export function socialLinksToDraft(links: SocialLink[] | undefined): Partial<Record<SocialKind, string>> {
  const out: Partial<Record<SocialKind, string>> = {};
  for (const l of links ?? []) out[l.kind] = l.url;
  return out;
}
