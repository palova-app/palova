/**
 * Seed de 2 tournois de démo dans club-demo (padel-arena-paris), pour tester à la main :
 *  - les rappels (clôture d'inscription / jour J) — voir prisma/trigger-tournament-reminders.ts
 *  - la table de marque (présences, banc, promotion de liste d'attente)
 *  - le groupe de chat post-clôture (créé automatiquement par le job de rappels une fois la
 *    clôture passée — voir prisma/trigger-tournament-reminders.ts pour le forcer sans attendre)
 *
 *  - « Tournoi de rentrée P100 » : inscriptions encore ouvertes (clôture dans 2 j, début dans 5 j),
 *    6 équipes CONFIRMED (dont test@palova.fr + joueur@palova.fr) + 1 équipe WAITLISTED.
 *    → pour tester le rappel de clôture + le rappel jour J + la liste d'attente.
 *  - « Open Padel du samedi » : inscriptions closes (clôture hier), début dans ~3 h,
 *    5 équipes CONFIRMED (présences variées PRESENT/ABSENT/UNSEEN) + 1 WAITLISTED
 *    + 1 joueur seul sur le banc (WALK_IN, pas encore apparié).
 *    → pour tester la table de marque (pointage, forfait, appariement banc, promotion)
 *      et le groupe de chat post-clôture (inscriptions déjà closes).
 * Un compte juge-arbitre dédié (arbitre@palova.fr, mdp password123, PAS staff) est désigné
 * référent des deux tournois, pour tester /me/refereeing en plus de /admin/tournaments/:id/table.
 *
 * Rejouable : supprime d'abord les tournois de CE club portant ces 2 noms (cascade sur
 * inscriptions/banc/journal/groupe de chat), puis les recrée avec les mêmes comptes joueurs.
 *
 * Lancement (dossier backend/) :  npx ts-node prisma/seed-tournaments-demo.ts
 *                            ou :  npm run db:seed:tournaments-demo
 */
import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const CLUB_ID = 'club-demo';
const REFEREE_EMAIL = 'arbitre@palova.fr';
const T1_NAME = 'Tournoi de rentrée P100';
const T2_NAME = 'Open Padel du samedi';
const SEEDED_NAMES = [T1_NAME, T2_NAME];

// Joueurs supplémentaires (club-demo n'a que 5 comptes de démo — pas assez pour remplir
// plusieurs tournois à 6+ équipes). Réutilisés d'un tournoi à l'autre (jamais 2 fois dans
// le MÊME tournoi).
const EXTRA_PLAYERS = [
  { email: 'tdemo-1@palova.fr',  firstName: 'Hugo',    lastName: 'Lefèvre' },
  { email: 'tdemo-2@palova.fr',  firstName: 'Manon',   lastName: 'Girard' },
  { email: 'tdemo-3@palova.fr',  firstName: 'Antoine', lastName: 'Faure' },
  { email: 'tdemo-4@palova.fr',  firstName: 'Léa',     lastName: 'Robert' },
  { email: 'tdemo-5@palova.fr',  firstName: 'Thomas',  lastName: 'Simon' },
  { email: 'tdemo-6@palova.fr',  firstName: 'Chloé',   lastName: 'Michel' },
  { email: 'tdemo-7@palova.fr',  firstName: 'Julien',  lastName: 'Leroy' },
  { email: 'tdemo-8@palova.fr',  firstName: 'Inès',    lastName: 'Morel' },
  { email: 'tdemo-9@palova.fr',  firstName: 'Maxime',  lastName: 'Bonnet' },
  { email: 'tdemo-10@palova.fr', firstName: 'Emma',    lastName: 'Dubois' },
  { email: 'tdemo-11@palova.fr', firstName: 'Nicolas', lastName: 'Garcia' },
  { email: 'tdemo-12@palova.fr', firstName: 'Laura',   lastName: 'Fontaine' },
  { email: 'tdemo-13@palova.fr', firstName: 'Kevin',   lastName: 'Lambert' },
];

function atLocalTime(daysAhead: number, hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, minute, 0, 0);
  return d;
}

// Début « imminent » (jour J) — repoussé à demain 10h si ça tombe hors horaires club (8h-22h).
function soon(hoursAhead: number): Date {
  const d = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  if (d.getHours() >= 21 || d.getHours() < 8) {
    d.setDate(d.getDate() + (d.getHours() < 8 ? 0 : 1));
    d.setHours(10, 0, 0, 0);
  }
  return d;
}

async function main() {
  const club = await prisma.club.findUnique({ where: { id: CLUB_ID } });
  if (!club) {
    console.log(`Club ${CLUB_ID} introuvable — lance d'abord npm run db:seed.`);
    return;
  }
  const clubSport = await prisma.clubSport.findFirst({ where: { clubId: CLUB_ID, sport: { key: 'padel' } } });
  if (!clubSport) {
    console.log(`Padel non activé sur ${CLUB_ID} — lance d'abord npm run db:seed.`);
    return;
  }

  const hashedPassword = await bcrypt.hash('password123', 10);

  // Juge-arbitre dédié : facette isReferee, PAS de rôle staff (ClubMember) — pour tester
  // /me/refereeing distinctement de l'accès staff (STAFF+) à /admin/tournaments/:id/table.
  const referee = await prisma.user.upsert({
    where: { email: REFEREE_EMAIL },
    update: { emailVerified: true },
    create: { email: REFEREE_EMAIL, password: hashedPassword, firstName: 'Denis', lastName: 'Fabre', emailVerified: true },
  });
  await prisma.clubMembership.upsert({
    where: { userId_clubId: { userId: referee.id, clubId: CLUB_ID } },
    update: { status: 'ACTIVE', isReferee: true },
    create: { userId: referee.id, clubId: CLUB_ID, status: 'ACTIVE', isReferee: true },
  });

  // Joueurs supplémentaires.
  const extraIds: string[] = [];
  for (const p of EXTRA_PLAYERS) {
    const u = await prisma.user.upsert({
      where: { email: p.email },
      update: { emailVerified: true },
      create: { email: p.email, password: hashedPassword, firstName: p.firstName, lastName: p.lastName, emailVerified: true },
    });
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: u.id, clubId: CLUB_ID } },
      update: { status: 'ACTIVE' },
      create: { userId: u.id, clubId: CLUB_ID, status: 'ACTIVE' },
    });
    extraIds.push(u.id);
  }

  const test = await prisma.user.findUniqueOrThrow({ where: { email: 'test@palova.fr' } });
  const joueur = await prisma.user.findUniqueOrThrow({ where: { email: 'joueur@palova.fr' } });

  // Rejouable : on efface nos tournois (cascade inscriptions/banc/journal/groupe de chat), jamais les autres.
  await prisma.tournament.deleteMany({ where: { clubId: CLUB_ID, name: { in: SEEDED_NAMES } } });

  type RegDef = { captainId: string; partnerId: string; status: 'CONFIRMED' | 'WAITLISTED'; captainPresence?: 'UNSEEN' | 'PRESENT' | 'ABSENT'; partnerPresence?: 'UNSEEN' | 'PRESENT' | 'ABSENT' };

  async function createTournamentWithRegs(def: {
    name: string; category: string; description: string; contactInfo: string | null;
    startTime: Date; endTime: Date; registrationDeadline: Date; maxTeams: number; entryFee: number;
    regs: RegDef[]; walkIn?: string;
  }) {
    const t = await prisma.tournament.create({
      data: {
        clubId: CLUB_ID, clubSportId: clubSport!.id, name: def.name, category: def.category,
        gender: 'MEN', openToWomen: true, description: def.description, contactInfo: def.contactInfo,
        startTime: def.startTime, endTime: def.endTime, registrationDeadline: def.registrationDeadline,
        maxTeams: def.maxTeams, entryFee: new Prisma.Decimal(def.entryFee), requirePrepayment: false,
        status: 'PUBLISHED', refereeUserId: referee.id,
      },
    });
    const base = Date.now() - def.regs.length * 60000; // échelonné → ordre = liste d'attente
    for (let i = 0; i < def.regs.length; i++) {
      const r = def.regs[i];
      await prisma.tournamentRegistration.create({
        data: {
          tournamentId: t.id, captainUserId: r.captainId, partnerUserId: r.partnerId, status: r.status,
          captainPresence: r.captainPresence ?? 'UNSEEN', partnerPresence: r.partnerPresence ?? 'UNSEEN',
          createdAt: new Date(base + i * 60000),
        },
      });
    }
    if (def.walkIn) {
      await prisma.tournamentBenchEntry.create({
        data: { tournamentId: t.id, userId: def.walkIn, source: 'WALK_IN', addedById: referee.id },
      });
    }
    return t;
  }

  const t1 = await createTournamentWithRegs({
    name: T1_NAME,
    category: 'P100',
    description: "Tournoi P100 messieurs (open), tableau à élimination directe. Inscriptions en binôme.",
    contactInfo: null,
    startTime: atLocalTime(5, 9, 0),
    endTime: atLocalTime(5, 18, 0),
    registrationDeadline: atLocalTime(2, 23, 59),
    maxTeams: 6,
    entryFee: 20,
    regs: [
      { captainId: test.id, partnerId: joueur.id, status: 'CONFIRMED' },
      { captainId: extraIds[0], partnerId: extraIds[1], status: 'CONFIRMED' },
      { captainId: extraIds[2], partnerId: extraIds[3], status: 'CONFIRMED' },
      { captainId: extraIds[4], partnerId: extraIds[5], status: 'CONFIRMED' },
      { captainId: extraIds[6], partnerId: extraIds[7], status: 'CONFIRMED' },
      { captainId: extraIds[8], partnerId: extraIds[9], status: 'CONFIRMED' },
      { captainId: extraIds[10], partnerId: extraIds[11], status: 'WAITLISTED' },
    ],
  });

  const t2StartTime = soon(3);
  const t2 = await createTournamentWithRegs({
    name: T2_NAME,
    category: 'P25',
    description: "Tournoi loisir ouvert à tous niveaux — ambiance conviviale, lots à gagner.",
    contactInfo: `Inscriptions closes — contact juge-arbitre : ${REFEREE_EMAIL}`,
    startTime: t2StartTime,
    endTime: new Date(t2StartTime.getTime() + 3 * 60 * 60 * 1000),
    registrationDeadline: new Date(Date.now() - 24 * 60 * 60 * 1000),
    maxTeams: 5,
    entryFee: 15,
    regs: [
      { captainId: test.id, partnerId: joueur.id, status: 'CONFIRMED' },
      { captainId: extraIds[2], partnerId: extraIds[3], status: 'CONFIRMED', captainPresence: 'PRESENT', partnerPresence: 'UNSEEN' },
      { captainId: extraIds[4], partnerId: extraIds[5], status: 'CONFIRMED', captainPresence: 'ABSENT', partnerPresence: 'ABSENT' },
      { captainId: extraIds[6], partnerId: extraIds[7], status: 'CONFIRMED', captainPresence: 'UNSEEN', partnerPresence: 'UNSEEN' },
      { captainId: extraIds[8], partnerId: extraIds[9], status: 'CONFIRMED', captainPresence: 'PRESENT', partnerPresence: 'ABSENT' },
      { captainId: extraIds[10], partnerId: extraIds[11], status: 'WAITLISTED' },
    ],
    walkIn: extraIds[12],
  });

  console.log(`✔ ${T1_NAME} (${t1.id}) — 6 CONFIRMED + 1 WAITLISTED, clôture dans 2 j, début dans 5 j.`);
  console.log(`✔ ${T2_NAME} (${t2.id}) — 5 CONFIRMED (présences variées, dont test@palova.fr/joueur@palova.fr UNSEEN) + 1 WAITLISTED + 1 banc WALK_IN, début ${t2StartTime.toLocaleString('fr-FR')}.`);
  console.log(`\nJ/A de démo : ${REFEREE_EMAIL} / password123 (pas staff — pour /me/refereeing/${t2.id}).`);
  console.log(`Table de marque staff : /admin/tournaments/${t2.id}/table (login admin@palova.fr ou staff@palova.fr).`);
  console.log(`test@palova.fr est inscrit dans « ${T1_NAME} » ET « ${T2_NAME} » (binôme avec joueur@palova.fr) — visible dans son Mon agenda / cloche, et pointable dans la table de marque.`);
  console.log(`\nPour déclencher les rappels + créer le groupe de chat de « ${T2_NAME} » sans attendre le cron :`);
  console.log(`  npx ts-node prisma/trigger-tournament-reminders.ts`);
}

main().finally(() => prisma.$disconnect());
