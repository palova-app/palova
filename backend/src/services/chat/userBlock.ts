import { prisma } from '../../db/prisma';

/** Blocage dans un sens OU l'autre entre deux joueurs (le sens n'est jamais révélé à l'appelant). */
export async function pairBlocked(a: string, b: string): Promise<boolean> {
  const block = await prisma.userBlock.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { id: true },
  });
  return !!block;
}
