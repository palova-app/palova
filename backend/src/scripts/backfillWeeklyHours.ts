/**
 * Remplissage one-shot des horaires par jour, depuis les heures entières existantes.
 *
 * Pour chaque club : la paire la plus répandue parmi ses terrains devient son défaut sur les
 * sept jours, et SEULS les terrains qui en sortent sont détachés avec les leurs. Un club dont
 * tous les terrains sont en 8h-22h obtient un écran propre et zéro changement visible.
 *
 * Idempotent : un club qui a déjà `weeklyHours` est sauté (relance sans dégât).
 *
 * Lancement : cd backend && node -r ts-node/register src/scripts/backfillWeeklyHours.ts
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import { pickClubDefaultHours, weeklyFromLegacy } from '../services/reservation/openingHours';

async function main() {
  const clubs = await prisma.club.findMany({
    where: { weeklyHours: { equals: Prisma.DbNull } },
    select: {
      id: true,
      name: true,
      resources: { select: { id: true, openHour: true, closeHour: true } },
    },
  });

  console.log(`${clubs.length} club(s) à traiter`);

  for (const club of clubs) {
    const def = pickClubDefaultHours(club.resources);
    const detached = club.resources.filter(
      (r) => r.openHour !== def.openHour || r.closeHour !== def.closeHour,
    );

    await prisma.$transaction([
      prisma.club.update({
        where: { id: club.id },
        data: { weeklyHours: weeklyFromLegacy(def.openHour, def.closeHour) as Prisma.InputJsonValue },
      }),
      ...detached.map((r) =>
        prisma.resource.update({
          where: { id: r.id },
          data: { weeklyHours: weeklyFromLegacy(r.openHour, r.closeHour) as Prisma.InputJsonValue },
        }),
      ),
    ]);

    console.log(
      `  ${club.name} → défaut ${def.openHour}h-${def.closeHour}h, ${detached.length} terrain(s) détaché(s)`,
    );
  }

  console.log('Terminé.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
