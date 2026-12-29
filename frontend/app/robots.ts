import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { clubSlugFromHost } from '@/lib/access/host';
import { ROOT_DOMAINS } from '@/lib/access/roots';
import { buildRobots } from '@/lib/seo/robotsRules';

// robots.txt par hôte (club vs plateforme). Le proxy ne réécrit pas ce chemin (extension
// .txt exclue de son matcher, comme app/manifest.ts) : le slug se résout depuis Host.
// Un club est totalement désindexé pour deux raisons distinctes — socle légal incomplet, ou
// site non publié. Toute erreur de fetch → repli sur `true` pour les deux, jamais de
// désindexation sur une panne transitoire de l'API.
export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get('host') || '';
  const slug = clubSlugFromHost(host, ROOT_DOMAINS);
  if (!slug) return buildRobots(null, host);
  const club = await api.getClub(slug).catch(() => null);
  return buildRobots(slug, host, club?.legalReady ?? true, club?.sitePublished ?? true);
}
