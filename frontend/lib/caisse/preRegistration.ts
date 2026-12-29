import type { PreRegistration, PreRegistrationStatus } from '@/lib/api';

/**
 * Pré-inscription à une offre — libellés et petites règles partagées par la vitrine, le profil
 * et la file du club. Le serveur reste le seul juge (`preRegistration.service`) ; ici on ne
 * fait que DIRE ce qu'il a décidé.
 */
const STATUS: Record<PreRegistrationStatus, string> = {
  PENDING: 'En attente du club',
  ACCEPTED: 'Acceptée — à régler au club',
  REFUSED: 'Non retenue',
  CANCELLED: 'Annulée',
  PAID: 'Réglée',
};
export const preRegistrationStatusLabel = (s: PreRegistrationStatus) => STATUS[s];

const ERRORS: Record<string, string> = {
  PRE_REGISTRATION_EXISTS: 'Vous avez déjà une demande en cours pour cette offre.',
  ALREADY_SUBSCRIBED: 'Vous avez déjà cette adhésion en cours.',
  PLAN_NOT_SELLABLE: 'Cette offre n’est pas en vente en ce moment.',
  OFFER_NOT_FOUND: 'Cette offre n’est plus proposée.',
  MEMBERSHIP_BLOCKED: 'Votre compte ne peut pas faire de demande dans ce club.',
  VALIDATION_ERROR: 'Votre message est trop long (500 caractères au plus).',
  PRE_REGISTRATION_NOT_PENDING: 'Cette demande a déjà été traitée.',
  PRE_REGISTRATION_NOT_FOUND: 'Cette demande n’existe plus.',
};
/** Jamais le code brut : un repli qui dit quoi faire. */
export const preRegistrationErrorLabel = (e: unknown) =>
  ERRORS[(e as Error)?.message] ?? 'La demande n’a pas pu être envoyée. Réessayez.';

/** La demande OUVERTE (en attente ou acceptée) du joueur pour une offre, ou null. */
export function openRequestFor(rows: PreRegistration[], kind: 'plan' | 'package', id: string): PreRegistration | null {
  return rows.find((r) => (r.status === 'PENDING' || r.status === 'ACCEPTED')
    && (kind === 'plan' ? r.plan?.id === id : r.packageTemplate?.id === id)) ?? null;
}

/** Nom et prix affichables d'une demande (adhésion OU carnet). */
export function preRegistrationOffer(r: Pick<PreRegistration, 'plan' | 'packageTemplate'>): { name: string; price: string | null } {
  if (r.plan) return { name: r.plan.name, price: r.plan.periodPrice };
  if (r.packageTemplate) return { name: r.packageTemplate.name, price: r.packageTemplate.price };
  return { name: 'Offre retirée', price: null };
}

/** Clé d'offre du panneau de vente de la caisse (`SellPanel`) : `subscription:<id>` ou `package:<id>`. */
export function sellKeyFor(r: Pick<PreRegistration, 'plan' | 'packageTemplate'>): string | null {
  if (r.plan) return `subscription:${r.plan.id}`;
  if (r.packageTemplate) return `package:${r.packageTemplate.id}`;
  return null;
}
