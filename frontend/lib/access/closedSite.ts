/**
 * Ce qu'annonce la page servie quand un club a fermé son site (`sitePublished = false`).
 *
 * ⚠️ Registre CÔTÉ FRONTEND SEULEMENT, et c'est délibéré : `ComingSoon` est rendu par le layout
 * serveur Next, et le formulaire de réglage vit dans le même conteneur. Le backend ne stocke
 * que des clés et du texte libre — il n'a aucun libellé à connaître, donc aucun miroir à tenir
 * aligné (contrairement à `openingHours` ou `scoreFormat`).
 *
 * ⚠️ Le motif est la SOURCE des deux textes, pas une étiquette posée à côté d'eux : un champ
 * vide retombe sur le texte du motif. C'est ce qui rend impossible l'état « motif = travaux,
 * texte = ouverture prochaine ».
 */
export const CLOSED_REASONS = ['COMING_SOON', 'MAINTENANCE', 'SEASONAL'] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

export interface ClosedTemplate {
  /** Libellé du motif dans le réglage (« En travaux »). */
  label: string;
  /** Pastille de la page fermée, rendue en capitales espacées. */
  badge: string;
  /** Phrase sous le nom du club. */
  message: string;
}

export const CLOSED_TEMPLATES: Record<ClosedReason, ClosedTemplate> = {
  COMING_SOON: {
    label: 'Ouverture prochaine',
    badge: 'Ouverture prochaine',
    message: 'Ce club prépare son espace. Revenez bientôt.',
  },
  MAINTENANCE: {
    label: 'En travaux',
    badge: 'Site en travaux',
    message: 'Notre site est momentanément fermé. Merci de votre patience.',
  },
  SEASONAL: {
    label: 'Fermeture saisonnière',
    badge: 'Fermeture saisonnière',
    message: 'Le club est fermé pour la saison. À très bientôt.',
  },
};

/** La pastille est rendue en capitales espacées : au-delà, elle se casse sur téléphone. */
export const CLOSED_BADGE_MAX = 24;
export const CLOSED_MESSAGE_MAX = 200;

/** Catalogue FERMÉ : une valeur inconnue (payload d'une version ultérieure) retombe sur le
 *  défaut plutôt que de rendre une page muette. */
export function closedTemplate(reason: string | null | undefined): ClosedTemplate {
  return CLOSED_TEMPLATES[(CLOSED_REASONS as readonly string[]).includes(reason ?? '')
    ? (reason as ClosedReason) : 'COMING_SOON'];
}

export interface ClosedSiteFields {
  closedReason?: string | null;
  closedBadge?: string | null;
  closedMessage?: string | null;
}

/** Point de passage UNIQUE de « qu'affiche la page fermée ? » — page ET bandeau du staff.
 *  Deux calculs jumeaux dériveraient (le bandeau annoncerait une pastille que la page ne rend
 *  pas), et personne ne le verrait avant qu'un club ne s'en plaigne. */
export function closedTexts(c: ClosedSiteFields): { badge: string; message: string } {
  const t = closedTemplate(c.closedReason);
  return {
    badge: (c.closedBadge ?? '').trim() || t.badge,
    message: (c.closedMessage ?? '').trim() || t.message,
  };
}
