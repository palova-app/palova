import { headers } from 'next/headers';

/**
 * Texte légal de la PLATEFORME, vide sur un hôte club.
 * ⚠️ Passé en prop à un composant client, il partait dans le code de la page même quand le club
 * affichait le sien : l'éditeur de Palova se lisait dans la source des pages de la démo.
 */
export async function platformBodyFor(body: string): Promise<string> {
  return (await headers()).get('x-club-slug') ? '' : body;
}
