import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { clubSlugFromHost } from '@/lib/access/host';
import { ROOT_DOMAINS } from '@/lib/access/roots';
import { isDemoClub } from '@/lib/access/demoClub';
import { platformClosed } from '@/lib/access/siteLock';
import { clubStaticEntries, clubDynamicEntries, platformEntries } from '@/lib/seo/sitemapEntries';

// sitemap.xml par hôte (même résolution que app/robots.ts et app/manifest.ts). Toute erreur
// de fetch (club suspendu/introuvable, API indisponible) → repli sur les pages statiques
// seules, jamais d'exception (comportement défensif, comme le manifest et les icônes).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = (await headers()).get('host') || '';
  const slug = clubSlugFromHost(host, ROOT_DOMAINS);
  if (!slug) return platformEntries(host, platformClosed(process.env));
  // Même règle qu'`app/robots.ts` : une démo ne s'indexe pas.
  if (isDemoClub(slug)) return [];
  // Les deux drapeaux de désindexation se résolvent indépendamment du Promise.all
  // tournois/events : sinon un échec voisin sans rapport ferait échouer tout le Promise.all
  // avant qu'ils ne soient lus, et le catch générique masquerait un club désindexé derrière
  // le repli statique.
  //
  // ⚠️ MÊMES DEUX RAISONS qu'`app/robots.ts`, et il faut les garder d'accord : socle légal
  // incomplet (rien à indexer, l'annuaire ne liste pas non plus) OU site non publié
  // (l'extérieur ne voit qu'une page d'attente). Un seul des deux ici, et le club sert
  // `Disallow: /` dans son robots.txt tout en annonçant dans son sitemap l'URL de chacune de
  // ses pages, de ses tournois et de ses events. Défauts `true` : un champ absent du payload
  // ou une panne de l'API ne doivent jamais désindexer.
  const club = await api.getClub(slug).catch(() => null);
  if (club && (club.legalReady === false || club.sitePublished === false)) return [];
  try {
    const [tournaments, events] = await Promise.all([api.getClubTournaments(slug), api.getClubEvents(slug)]);
    return [...clubStaticEntries(host), ...clubDynamicEntries(host, tournaments, events)];
  } catch {
    return clubStaticEntries(host);
  }
}
