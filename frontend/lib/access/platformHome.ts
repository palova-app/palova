import { SELF_HOSTED } from '../platform/operator';

/** La page que voit un visiteur sans session qui arrive sur l'accueil de palova.fr. */
export const VISITOR_HOME = '/pour-les-clubs';

/**
 * L'accueil de la plateforme (parties, tournois, clubs autour de soi) n'a de sens que connecté :
 * un inconnu y trouvait une liste presque vide. Sans session, il va donc sur la présentation.
 * ⚠️ Hôte plateforme seulement : l'accueil d'un club est SA vitrine.
 */
export function visitorHomeFor(slug: string | null, pathname: string, hasSession: boolean, selfHosted = SELF_HOSTED): string | null {
  // Une installation tierce n'a pas de présentation de Palova à montrer : l'accueil liste ses clubs.
  if (selfHosted) return null;
  return !slug && !hasSession && pathname === '/' ? VISITOR_HOME : null;
}
