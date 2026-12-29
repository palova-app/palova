/**
 * Coordonnées de contact d'un hôte (J/A ou organisateur) — module PUR, aucun import.
 *
 * Il n'existe aucun validateur email/téléphone partagé dans le backend : celui-ci est
 * volontairement permissif. Il refuse la saisie manifestement fausse (« appelez-moi »,
 * un email sans domaine) sans prétendre valider les formats internationaux — un J/A
 * étranger doit pouvoir saisir son numéro.
 *
 * Une coordonnée vide vaut `null`, c'est-à-dire **canal décoché** : l'état « canal activé mais
 * sans coordonnée » n'est pas représentable, donc aucun canal ne peut être inopérant.
 */
export type ContactKind = 'PHONE' | 'EMAIL';

const PHONE_RE = /^[0-9+.\-\s()]{5,25}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_LEN = 120;

/** Normalise une coordonnée saisie. Vide → `null`. Saisie invalide → `VALIDATION_ERROR`. */
export function normalizeContactValue(kind: ContactKind, raw: unknown): string | null {
  const v = (raw ?? '').toString().trim();
  if (!v) return null;
  if (v.length > MAX_LEN) throw new Error('VALIDATION_ERROR');
  if (kind === 'PHONE' && !PHONE_RE.test(v)) throw new Error('VALIDATION_ERROR');
  if (kind === 'EMAIL' && !EMAIL_RE.test(v)) throw new Error('VALIDATION_ERROR');
  return v;
}
