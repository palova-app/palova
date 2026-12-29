import { prisma } from '../../db/prisma';
import { isDemoSlug } from '../prospectDemo/markers';

export interface ManagerAccess {
  user: { id: string; email: string; tokenVersion: number };
  slug: string;
  code: string;
}

/**
 * Le compte gérant que le bouton « Ouvrir votre espace gérant » peut ouvrir, ou `null`.
 *
 * ⚠️ **Toutes les conditions sont nécessaires**, et chacune ferme une porte :
 *  - le prospect existe et n'a pas demandé à ne plus rien recevoir (UNSUBSCRIBED) ;
 *  - il a une démonstration DÉDIÉE (`demoClubId`) — jamais la démo générique `demo`, partagée
 *    par tous les visiteurs ;
 *  - ce club est bien une démonstration (`isDemoSlug`) : une démo convertie en vrai club
 *    (`convert`) perd son préfixe, et le lien parti dans le mail ne doit plus rien ouvrir ;
 *  - le compte ouvert est le PROPRIÉTAIRE de ce club-là, un compte fictif créé avec la démo.
 */
export async function managerAccessFor(prospectId: string): Promise<ManagerAccess | null> {
  const prospect = await prisma.prospectClub.findUnique({
    where: { id: prospectId },
    select: { status: true, code: true, demoClubId: true },
  });
  if (!prospect || prospect.status === 'UNSUBSCRIBED' || !prospect.demoClubId || !prospect.code) return null;

  const club = await prisma.club.findUnique({ where: { id: prospect.demoClubId }, select: { id: true, slug: true } });
  if (!club || club.slug === 'demo' || !isDemoSlug(club.slug)) return null;

  const owner = await prisma.clubMember.findFirst({
    where: { clubId: club.id, role: 'OWNER' },
    orderBy: { createdAt: 'asc' },
    select: { user: { select: { id: true, email: true, tokenVersion: true, deletedAt: true } } },
  });
  const user = owner?.user;
  if (!user || user.deletedAt) return null;

  return { user: { id: user.id, email: user.email, tokenVersion: user.tokenVersion }, slug: club.slug, code: prospect.code };
}
