// Mise en forme d'un numéro de téléphone pour l'AFFICHAGE, et lien `tel:` pour l'appel.
// Purs, aucun I/O — le champ est du texte libre saisi par le club, jamais une donnée validée.

/** Chiffres du numéro, séparateurs de saisie (espaces, points, tirets, parenthèses) retirés. */
function digits(raw: string): string {
  return raw.replace(/[\s.\-()]/g, '');
}

/**
 * Un numéro français **compact**, ramené à sa forme nationale (`0X…`) ou internationale
 * (`+33X…`) — `null` si ce n'est pas un numéro français reconnaissable.
 *
 * ⚠️ Reconnaître, jamais deviner : le champ accepte un numéro étranger, un poste, ou une phrase.
 * Ce qui n'entre pas dans ces trois formes est rendu tel que le club l'a écrit.
 */
function frenchNumber(raw: string): { national: string; intl: boolean } | null {
  const d = digits(raw);
  if (/^0[1-9]\d{8}$/.test(d)) return { national: d, intl: false };
  if (/^\+33[1-9]\d{8}$/.test(d)) return { national: `0${d.slice(3)}`, intl: true };
  if (/^0033[1-9]\d{8}$/.test(d)) return { national: `0${d.slice(4)}`, intl: true };
  return null;
}

/**
 * « 06 39 98 00 04 » au lieu de « 0639980004 ».
 *
 * ⚠️ Idempotent : la moitié des fiches portent déjà des espaces, des points ou des tirets, et
 * cette fonction est appelée au rendu, pas à la saisie.
 *
 * ⚠️ Un numéro international garde son indicatif détaché (« +33 6 10 … ») : le coller aux
 * chiffres suivants le rendrait illisible.
 */
export function formatPhoneFr(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  const fr = frenchNumber(s);
  if (!fr) return s;
  // National : paires sur les DIX chiffres (« 06 39 98 00 04 »). International : le 0 de tête
  // devient l'indicatif, et le chiffre qui le suivait reste seul (« +33 6 39 98 00 04 »).
  if (!fr.intl) return fr.national.replace(/(\d\d)(?=\d)/g, '$1 ');
  return `+33 ${fr.national[1]} ${fr.national.slice(2).replace(/(\d\d)(?=\d)/g, '$1 ')}`;
}

/**
 * `tel:0639980004` — le lien d'appel, toujours compact.
 *
 * ⚠️ Rend `null` (pas une chaîne vide) quand il n'y a rien d'appelable : l'appelant doit pouvoir
 * ne PAS rendre le lien, plutôt qu'un `<a href="tel:">` qui n'appelle personne.
 */
export function telHref(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const fr = frenchNumber(s);
  if (fr) return `tel:${fr.intl ? `+33${fr.national.slice(1)}` : fr.national}`;
  // ⚠️ Le lien est PLUS permissif que la mise en forme : un numéro étranger (« +41 22 … ») ou
  // d'une longueur inhabituelle reste parfaitement appelable, même si on ne sait pas l'espacer.
  // N'exiger que du français ferait perdre son bouton d'appel à un club frontalier.
  const compact = digits(s);
  return /^\+?\d{3,}$/.test(compact) ? `tel:${compact}` : null;
}
