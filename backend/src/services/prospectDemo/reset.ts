import { PrismaClient } from '@prisma/client';
import { populateDemoClub, PopulateOptions } from './populate';
import { ProspectDemoDefinition } from './definition';
import { sweepVisitorTraces } from './sweep';
import { DemoPasswords } from './passwords';

/** Les clubs de démonstration connus — c'est la ligne `DemoClub` qui fait foi, pas le slug. */
export async function listDemoClubIds(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.demoClub.findMany({ select: { clubId: true } });
  return rows.map((r) => r.clubId);
}

/**
 * Remet un club de démonstration à neuf : on balaie ce qu'un visiteur a laissé, puis on rejoue
 * le décor à partir de la fiche enregistrée.
 *
 * ⚠️ **Balayer AVANT de rejouer.** Le moteur recrée des réservations sur les mêmes créneaux :
 * balayer après effacerait ce qu'on vient de semer.
 *
 * ⚠️ **Les mots de passe viennent de l'ENVIRONNEMENT, jamais de la ligne** — elle n'en contient
 * aucun, et c'est ce qui permet de changer `DEMO_PLAYER_PASSWORD` puis de rejouer pour l'appliquer.
 *
 * ⚠️ **Pas de `stripDemoContent` ici** : il est fait pour la conversion, il emporte adhésions et
 * comptes, et coûterait bien plus cher pour un résultat que le rejeu donne déjà.
 *
 * ⚠️ Le balayage est transactionnel, le rejeu ne l'est pas (il dure ~40 s, bien au-delà de ce
 * qu'une transaction Postgres doit tenir) — c'est déjà ainsi que `populateDemoClub` fonctionne
 * pour ses deux appelants existants.
 */
export async function resetDemoClub(
  prisma: PrismaClient,
  clubId: string,
  passwords: DemoPasswords,
): Promise<void> {
  const row = await prisma.demoClub.findUnique({ where: { clubId } });
  if (!row) throw new Error('DEMO_CLUB_NOT_FOUND');

  await prisma.$transaction(async (tx) => {
    await sweepVisitorTraces(tx, clubId);
  }, { timeout: 120_000 });

  const opts = {
    ...(row.options as unknown as Omit<PopulateOptions, 'password' | 'playerPassword'>),
    password: passwords.password,
    playerPassword: passwords.playerPassword,
  } as PopulateOptions;

  await populateDemoClub(prisma, row.definition as unknown as ProspectDemoDefinition, opts);
}
