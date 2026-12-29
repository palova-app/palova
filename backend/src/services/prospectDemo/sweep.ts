import { Prisma } from '@prisma/client';
import { DEMO_EMAIL_DOMAIN, DEMO_SEED_MARKER } from './markers';

/**
 * Efface ce qu'un VISITEUR a laissé dans un club de démonstration, sans toucher aux comptes.
 *
 * `populateDemoClub` remet le décor en place à chaque rejeu, mais il ne supprime que ce qui
 * porte SON marqueur. Un prospect connecté sur le compte joueur, lui, crée des objets
 * ordinaires — et le visiteur suivant se connecte sur le MÊME compte et les retrouve : ses
 * réservations dans la grille, ses alertes dans son panneau, ses conversations dans sa boîte.
 *
 * ⚠️ Le critère de compte est DOUBLE, comme dans `stripDemoContent` : appartenir à CE club ET
 * porter le domaine de démonstration. Un vrai joueur venu s'inscrire pendant l'essai survit.
 *
 * ⚠️ À la différence de `stripDemoContent`, cette fonction ne supprime **ni les adhésions ni
 * les comptes** : le décor est rejoué juste après, les comptes doivent être là pour l'accueillir.
 *
 * ⚠️ Rejouable : deux appels successifs donnent le même résultat.
 */
export async function sweepVisitorTraces(
  tx: Prisma.TransactionClient,
  clubId: string,
): Promise<void> {
  const resources = await tx.resource.findMany({ where: { clubId }, select: { id: true } });
  const resourceIds = resources.map((r) => r.id);

  const domainFilter = { user: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } } };
  const [memberships, staff] = await Promise.all([
    tx.clubMembership.findMany({ where: { clubId, ...domainFilter }, select: { userId: true } }),
    tx.clubMember.findMany({ where: { clubId, ...domainFilter }, select: { userId: true } }),
  ]);
  const userIds = [...new Set([...memberships, ...staff].map((m) => m.userId))];

  // ⚠️ Deux critères : le marqueur couvre ce que le moteur a semé, l'auteur couvre ce que le
  // visiteur a réservé lui-même. Sans le second, la grille garde les réservations du prospect
  // précédent — et le moteur, lui, ne les voit pas.
  await tx.reservation.deleteMany({
    where: {
      resourceId: { in: resourceIds },
      OR: [{ notes: DEMO_SEED_MARKER }, { userId: { in: userIds } }],
    },
  });

  // Rien de plus à faire s'il n'y a aucun compte fictif : le décor n'a pas encore été semé.
  if (userIds.length === 0) return;

  await tx.matchAlert.deleteMany({ where: { userId: { in: userIds } } });
  await tx.slotAlert.deleteMany({ where: { userId: { in: userIds } } });

  // ⚠️ Dans les deux sens : la paire est canonique (`userAId < userBId`), le compte de démo
  // peut être d'un côté comme de l'autre. Les messages partent en cascade.
  await tx.conversation.deleteMany({
    where: { OR: [{ userAId: { in: userIds } }, { userBId: { in: userIds } }] },
  });
}
