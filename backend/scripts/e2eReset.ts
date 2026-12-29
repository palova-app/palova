/**
 * Remet à zéro le club des parcours navigateur (préprod). Lancé par le job CI « Parcours
 * navigateur » avant chaque passage :
 *   docker exec palova-backend-1 node -r ts-node/register scripts/e2eReset.ts
 *
 * ⚠️ Refuse de tourner sans E2E_RESET_ALLOWED=1 (cf. utils/e2eGuard.ts).
 * ⚠️ Les COMPTES survivent d'un passage à l'autre (upsert, mot de passe reposé) : les supprimer
 *    buterait sur des liens en Restrict (matchs créés, participations). Seul le CLUB est détruit
 *    puis recréé, avec tout ce qu'il porte.
 * ⚠️ Horaires 00:00–24:00 tous les jours : un créneau existe à n'importe quelle heure de passage.
 *    Durée = pas = 90 min, donc les départs tombent à 00h00, 01h30… 10h30, 12h00… 18h00.
 */
import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { DateTime } from 'luxon';
import { prisma } from '../src/db/prisma';
import { seedSports } from '../src/utils/seedSports';
import { LEGAL_VERSIONS } from '../src/content/legalVersions';
import { E2E, assertE2eResetAllowed } from '../src/utils/e2eGuard';

const TZ = 'Europe/Paris';
const DURATION_MIN = 90;
const PRICE = 40; // € par créneau, 4 places → 10 € la place
const ALL_DAY = { open: '00:00', close: '24:00' };

async function purgeClub() {
  const club = await prisma.club.findUnique({ where: { slug: E2E.slug }, select: { id: true } });
  if (!club) return;
  // Ordre imposé par les liens en Restrict : matchs (créateur), puis réservations (terrain),
  // puis séries (terrain), puis le club — qui emporte le reste en cascade.
  await prisma.match.deleteMany({ where: { clubId: club.id } });
  await prisma.reservation.deleteMany({ where: { resource: { clubId: club.id } } });
  await prisma.reservationSeries.deleteMany({ where: { clubId: club.id } });
  await prisma.club.delete({ where: { id: club.id } });
}

async function upsertUser(email: string, firstName: string, lastName: string, sex: 'MALE' | 'FEMALE', hashed: string) {
  const user = await prisma.user.upsert({
    where: { email },
    update: { password: hashed, firstName, lastName, sex, emailVerified: true, playingSide: 'BOTH', deletedAt: null },
    create: { email, password: hashed, firstName, lastName, sex, emailVerified: true, playingSide: 'BOTH' },
  });
  // CGU et confidentialité à la version courante : sinon le bandeau de mise à jour légale
  // s'intercale dans les parcours. Seulement si elle manque : les comptes survivent d'un passage
  // à l'autre, une ligne par passage finirait par en empiler des milliers.
  for (const document of ['CGU', 'PRIVACY'] as const) {
    const version = LEGAL_VERSIONS[document];
    const already = await prisma.legalAcceptance.findFirst({ where: { userId: user.id, document, version }, select: { id: true } });
    if (!already) await prisma.legalAcceptance.create({ data: { userId: user.id, document, version, context: 'e2e' } });
  }
  return user;
}

async function main() {
  const password = assertE2eResetAllowed(process.env);
  await seedSports(prisma);
  await purgeClub();

  const weeklyHours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, ALL_DAY]));
  const club = await prisma.club.create({
    data: {
      slug: E2E.slug, name: E2E.clubName,
      address: '1 rue des Tests', city: 'Paris', postalCode: '75001', country: 'FR', timezone: TZ,
      status: 'ACTIVE', sitePublished: true, levelSystemEnabled: false,
      publicBookingDays: 14, memberBookingDays: 14,
      weeklyHours,
      quickPaymentMethods: ['CASH', 'CARD'],
      // Un club de test : ni facturé, ni dans l'annuaire, ni dans les vitrines nationales.
      billingExempt: true, listedInDirectory: false, listTournamentsNationally: false, listOpenMatchesNationally: false,
      // Socle légal complet : sans lui la vente est refusée (assertCanSellOnline).
      legalEntityName: 'Club E2E (test)', legalForm: 'Association', siret: '00000000000000',
      legalRepresentative: 'Équipe Palova', legalEmail: 'legal@e2e.palova.test', legalPhone: '0100000000',
    },
  });

  const padel = await prisma.sport.findUniqueOrThrow({ where: { key: 'padel' }, select: { id: true } });
  const clubSport = await prisma.clubSport.create({
    data: { clubId: club.id, sportId: padel.id, durationsMin: [DURATION_MIN] },
  });
  const courts = [];
  for (const name of E2E.courts) {
    courts.push(await prisma.resource.create({
      data: {
        clubId: club.id, clubSportId: clubSport.id, name, price: PRICE, isActive: true,
        openHour: 0, closeHour: 24,
        attributes: { format: 'double', surface: 'Gazon synthétique', coverage: 'indoor', lighting: true },
      },
    }));
  }

  const hashed = await bcrypt.hash(password, 10);
  const staff = await upsertUser(E2E.staffEmail, 'Sam', 'Staff', 'MALE', hashed);
  const p1 = await upsertUser(E2E.player1Email, 'Jules', 'Premier', 'MALE', hashed);
  const p2 = await upsertUser(E2E.player2Email, 'Jade', 'Second', 'FEMALE', hashed);

  await prisma.clubMember.create({ data: { userId: staff.id, clubId: club.id, role: 'STAFF' } });
  for (const u of [p1, p2]) {
    await prisma.clubMembership.create({ data: { userId: u.id, clubId: club.id, status: 'ACTIVE' } });
  }

  const day = (plusDays: number, hm: string) => {
    const [h, m] = hm.split(':').map(Number);
    const s = DateTime.now().setZone(TZ).plus({ days: plusDays }).set({ hour: h, minute: m, second: 0, millisecond: 0 });
    return { startTime: s.toJSDate(), endTime: s.plus({ minutes: DURATION_MIN }).toJSDate() };
  };

  // Partie ouverte de joueur1, demain 10h30, terrain 1 : 3 places libres, amicale, sans niveau ni genre.
  const open = await prisma.reservation.create({
    data: {
      resourceId: courts[0].id, userId: p1.id, ...day(1, '10:30'), status: 'CONFIRMED', type: 'COURT',
      visibility: 'PUBLIC', competitive: false, title: 'Partie ouverte E2E', totalPrice: PRICE,
    },
  });
  await prisma.reservationParticipant.create({
    data: { reservationId: open.id, userId: p1.id, isOrganizer: true, share: PRICE * 100, joinedAt: new Date() },
  });

  // Réservation de joueur2 AUJOURD'HUI 00h00, terrain 2, rien d'encaissé : c'est elle que la
  // caisse (filtrée sur le jour) doit solder.
  const unpaid = await prisma.reservation.create({
    data: {
      resourceId: courts[1].id, userId: p2.id, ...day(0, '00:00'), status: 'CONFIRMED', type: 'COURT',
      title: 'Réservation à encaisser E2E', totalPrice: PRICE,
    },
  });
  await prisma.reservationParticipant.create({
    data: { reservationId: unpaid.id, userId: p2.id, isOrganizer: true, share: PRICE * 100, joinedAt: new Date() },
  });

  // Code d'invitation fixe : franchit la page « sur invitation ». Fiche que la campagne
  // n'écrira jamais (EXCLUDED).
  await prisma.prospectClub.upsert({
    where: { email: E2E.prospectEmail },
    update: { code: E2E.inviteCode, status: 'EXCLUDED' },
    create: {
      name: 'Parcours navigateur', email: E2E.prospectEmail, city: 'Paris', region: 'Île-de-France',
      source: 'script', code: E2E.inviteCode, status: 'EXCLUDED', note: 'Code des parcours navigateur (scripts/e2eReset.ts).',
    },
  });

  console.log(`Club de test prêt : ${E2E.slug} (${courts.length} terrains, partie ouverte ${open.id}, à encaisser ${unpaid.id}).`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; await prisma.$disconnect(); });
