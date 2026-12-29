import { RefereeContact } from '@/lib/api';

// Partagé par la fiche tournoi (juge-arbitre) et la fiche event (organisateur) : il vit dans
// `lib/` et non dans le composant tournoi, sinon la fiche event importerait un helper depuis
// `components/tournament/` — un couplage à l'envers.

/**
 * Coordonnées cliquables à poser sur une tuile méta, dans l'ordre d'affichage.
 * Tableau vide = rien à montrer (aucun canal à coordonnée, ou canaux pas encore connus).
 * La messagerie n'en fait pas partie : elle est rendue en bouton, pas en lien.
 *
 * `nowrap` sur le téléphone : un numéro coupé en « 06 12 / 34 56 / 78 » est illisible, et il
 * est toujours assez court pour tenir sur une ligne. L'email, lui, peut être arbitrairement
 * long : on le laisse se couper plutôt que déborder la bande.
 */
export function contactLinks(contact?: RefereeContact | null): { href: string; label: string; nowrap?: boolean }[] {
  if (!contact) return [];
  const links: { href: string; label: string; nowrap?: boolean }[] = [];
  if (contact.phone) links.push({ href: `tel:${contact.phone.replace(/[\s.()-]/g, '')}`, label: contact.phone, nowrap: true });
  if (contact.email) links.push({ href: `mailto:${contact.email}`, label: contact.email });
  return links;
}
