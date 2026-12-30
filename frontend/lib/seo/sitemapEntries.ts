import type { MetadataRoute } from 'next';
import type { Tournament, ClubEvent } from '../api';
import { isOpenToEveryone } from '../access/openPaths';
import { SELF_HOSTED } from '../platform/operator';
import { TWO_WAYS_PATH } from '../club/twoWays';
import { TOPIC_PAGES, topicPath } from '../club/topicPages';

/** Pages statiques d'un club (pures — indépendantes des données du club). */
export function clubStaticEntries(host: string): MetadataRoute.Sitemap {
  const base = `https://${host}`;
  return [
    { url: `${base}/`, priority: 1 },
    { url: `${base}/club`, priority: 0.8 },
    { url: `${base}/events`, priority: 0.7 },
    { url: `${base}/parties`, priority: 0.5 },
  ];
}

/** Tournois/events PUBLIÉS d'un club → entrées dynamiques du sitemap. */
export function clubDynamicEntries(host: string, tournaments: Tournament[], events: ClubEvent[]): MetadataRoute.Sitemap {
  const base = `https://${host}`;
  return [
    ...tournaments.filter((t) => t.status === 'PUBLISHED').map((t) => ({ url: `${base}/tournois/${t.id}`, priority: 0.6 })),
    ...events.filter((e) => e.status === 'PUBLISHED').map((e) => ({ url: `${base}/events/${e.id}`, priority: 0.6 })),
  ];
}

/**
 * Pages statiques de l'hôte plateforme. Site sur invitation (`closed`) : seulement celles que
 * tout le monde peut lire — les autres n'affichent que « sur invitation ».
 */
export function platformEntries(host: string, closed = false): MetadataRoute.Sitemap {
  const base = `https://${host}`;
  if (SELF_HOSTED) {
    return ['/', '/cgu', '/cgv', '/mentions-legales', '/confidentialite']
      .map((path) => ({ url: `${base}${path}`, priority: path === '/' ? 1 : 0.2 }));
  }
  const entries = [
    // Pas de `/` : sans session il renvoie vers la présentation (cf. `lib/access/platformHome.ts`),
    // qui est donc la page d'entrée du site pour un moteur de recherche.
    { url: `${base}/pour-les-clubs`, priority: 1 },
    ...TOPIC_PAGES.map((t) => ({ url: `${base}${topicPath(t.slug)}`, priority: 0.8 })),
    { url: `${base}${TWO_WAYS_PATH}`, priority: 0.8 },
    { url: `${base}/tarifs`, priority: 0.6 },
    { url: `${base}/offres`, priority: 0.6 },
    { url: `${base}/faq`, priority: 0.4 },
    { url: `${base}/cgu`, priority: 0.2 },
    { url: `${base}/cgv`, priority: 0.2 },
    { url: `${base}/mentions-legales`, priority: 0.2 },
    { url: `${base}/confidentialite`, priority: 0.2 },
  ];
  return closed ? entries.filter((e) => isOpenToEveryone(e.url.slice(base.length))) : entries;
}
