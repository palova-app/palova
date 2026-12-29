import type { Request, RequestHandler } from 'express';
import { prisma } from '../db/prisma';
import { optionalAuth, type AuthRequest } from './auth';

/**
 * Verrou de publication côté API : tant que `Club.sitePublished` est faux, les lectures publiques
 * et les nouveaux engagements ne sont ouverts qu'à son ÉQUIPE (`ClubMember`), même règle que `ClubService.resolveSlug`.
 * La page « ouverture prochaine » du frontend ne protège que les pages, pas les données.
 *
 * ⚠️ À poser sur TOUTE nouvelle lecture publique d'un club (test de garde :
 * `closedSite.routes.test.ts`). Restent ouverts : `_resolve`, l'icône, les sponsors (écran de
 * connexion), la FAQ et les pages légales.
 * ⚠️ Répond comme un club inconnu (404), pour ne pas confirmer qu'il se prépare.
 */
type Lookup = 'slug' | 'tournament' | 'event' | 'lesson' | 'resource';

interface ClubGate { id: string; sitePublished: boolean }
const CLUB_GATE = { id: true, sitePublished: true } as const;

async function findClub(by: Lookup, key: string): Promise<ClubGate | null> {
  const where = { id: key };
  const select = { club: { select: CLUB_GATE } };
  switch (by) {
    case 'slug': return prisma.club.findUnique({ where: { slug: key }, select: CLUB_GATE });
    case 'tournament': return (await prisma.tournament.findUnique({ where, select }))?.club ?? null;
    case 'event': return (await prisma.clubEvent.findUnique({ where, select }))?.club ?? null;
    case 'lesson': return (await prisma.lesson.findUnique({ where, select }))?.club ?? null;
    case 'resource': return (await prisma.resource.findUnique({ where, select }))?.club ?? null;
  }
}

// Clubs publiés vus récemment : la grille Réserver (rush de minuit) ne paie pas une lecture par
// appel. On ne retient QUE « publié » : publier agit donc tout de suite, dépublier sous 10 s.
// Clés = slugs de clubs réels, donc borné. TTL 0 sous jest, comme les autres caches.
const publishedUntil = new Map<string, number>();
let ttlMs = process.env.NODE_ENV === 'test' ? 0 : 10_000;
export function _setPublishedCacheTtl(ms: number): void { ttlMs = ms; publishedUntil.clear(); }

/** Le site est-il fermé pour ce lecteur ? Un club introuvable n'est pas « fermé » : la route répond. */
export async function isClosedFor(by: Lookup, key: string, userId: string | undefined): Promise<boolean> {
  if (by === 'slug' && (publishedUntil.get(key) ?? 0) > Date.now()) return false;
  const club = await findClub(by, key);
  if (!club) return false;
  if (club.sitePublished !== false) {
    if (by === 'slug' && ttlMs > 0) publishedUntil.set(key, Date.now() + ttlMs);
    return false;
  }
  if (!userId) return true;
  const staff = await prisma.clubMember.findUnique({
    where: { userId_clubId: { userId, clubId: club.id } }, select: { id: true },
  });
  return staff == null;
}

/**
 * À poser devant une lecture publique, et APRÈS `authMiddleware` devant tout nouvel engagement
 * d'un joueur (réserver, s'inscrire, acheter, adhérer). Annuler ou payer l'existant reste permis.
 * `keyOf` : où lire l'identifiant quand il n'est pas dans l'adresse.
 */
export function openSiteOnly(by: Lookup, keyOf?: (req: Request) => unknown): RequestHandler {
  const read = keyOf ?? ((req: Request) => req.params[by === 'slug' ? 'slug' : 'id']);
  const notFound = by === 'slug' ? 'CLUB_NOT_FOUND' : `${by.toUpperCase()}_NOT_FOUND`;
  return (req, res, next) => {
    const check = async (): Promise<void> => {
      try {
        const key = read(req);
        // Identifiant absent ou mal formé : la validation de la route répond.
        if (typeof key === 'string' && key && await isClosedFor(by, key, (req as AuthRequest).user?.id)) {
          res.status(404).json({ error: notFound });
          return;
        }
      } catch (err) { return next(err); }
      next();
    };
    if ((req as AuthRequest).user) { void check(); return; }
    void optionalAuth(req as AuthRequest, res, () => { void check(); }).catch(next);
  };
}
