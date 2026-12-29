import { prisma } from '../../db/prisma';
import { DEMO_EMAIL_DOMAIN } from './markers';

/** Le seul club dont l'espace gérant se visite : la démo générale. Les `demo-<club>` portent le
 *  nom de vrais clubs démarchés et ont leur propre lien (`managerAccessFor`). */
export const PUBLIC_DEMO_SLUG = 'demo';

export interface DemoViewAccess {
  user: { id: string; email: string; tokenVersion: number };
  clubId: string;
}

/**
 * Le compte gérant fictif que la visite emprunte, ou `null`.
 * ⚠️ Le compte doit porter le domaine de démonstration : si un vrai compte devenait propriétaire
 * de la démo, la visite s'éteindrait au lieu d'ouvrir une session sur une vraie personne.
 */
export async function demoViewAccess(): Promise<DemoViewAccess | null> {
  const row = await prisma.demoClub.findFirst({
    where: { club: { slug: PUBLIC_DEMO_SLUG } },
    select: { clubId: true },
  });
  if (!row) return null;
  const owner = await prisma.clubMember.findFirst({
    where: {
      clubId: row.clubId, role: 'OWNER',
      user: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` }, deletedAt: null, isSuperAdmin: false },
    },
    orderBy: { createdAt: 'asc' },
    select: { user: { select: { id: true, email: true, tokenVersion: true } } },
  });
  return owner ? { user: owner.user, clubId: row.clubId } : null;
}
