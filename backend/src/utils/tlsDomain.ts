import { prisma } from '../db/prisma';
import { rootDomains } from './rootDomains';

/** Sous-domaines techniques servis par Caddy. */
const TECHNICAL = new Set(['www', 'api']);

/**
 * Caddy peut-il demander un certificat pour ce domaine ? Nos racines, `www`/`api`, et les
 * sous-domaines d'un club existant (adresse actuelle ou ancienne, qui redirige). Sans ce contrôle,
 * des adresses inventées épuisent le quota de certificats, et un vrai club neuf n'en obtient plus.
 */
export async function tlsDomainAllowed(domain: string): Promise<boolean> {
  const root = rootDomains().find((r) => domain === r || domain.endsWith(`.${r}`));
  if (!root) return false;
  if (domain === root) return true;
  const label = domain.slice(0, -(root.length + 1));
  if (TECHNICAL.has(label)) return true;
  if (!/^[a-z0-9-]{1,63}$/.test(label)) return false;
  if (await prisma.club.findUnique({ where: { slug: label }, select: { id: true } })) return true;
  return (await prisma.clubSlugAlias.findUnique({ where: { slug: label }, select: { slug: true } })) != null;
}
