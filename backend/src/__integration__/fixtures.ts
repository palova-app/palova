import { randomUUID } from 'crypto';
import { prisma } from '../db/prisma';

/**
 * Un club de padel neuf, un terrain à 40 €, et `players` membres actifs. Chaque appel crée ses
 * propres lignes (suffixe aléatoire) : les tests ne se marchent pas dessus et la base de test
 * n'a jamais besoin d'être vidée.
 */
export async function makeClub(players: number) {
  const tag = randomUUID().slice(0, 8);
  const sport = await prisma.sport.upsert({
    where: { key: 'padel' },
    update: {},
    create: { key: 'padel', name: 'Padel' },
  });
  const club = await prisma.club.create({
    data: { slug: `int-${tag}`, name: `Club ${tag}`, address: '1 rue du Test' },
  });
  const clubSport = await prisma.clubSport.create({ data: { clubId: club.id, sportId: sport.id } });
  const resource = await prisma.resource.create({
    data: { clubId: club.id, clubSportId: clubSport.id, name: 'Terrain 1', price: 40 },
  });
  const users = [];
  for (let i = 0; i < players; i++) {
    const user = await prisma.user.create({
      data: { email: `int-${tag}-${i}@example.test`, password: 'x', firstName: `Joueur${i}`, lastName: tag },
    });
    await prisma.clubMembership.create({ data: { userId: user.id, clubId: club.id } });
    users.push(user);
  }
  return { club, resource, users };
}

/** Demain à `hour` h `minute`, en UTC — loin de toute fenêtre « créneau passé ». */
export function tomorrowAt(hour: number, minute = 0): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

export function plusMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}
