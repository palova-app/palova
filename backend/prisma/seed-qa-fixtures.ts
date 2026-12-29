/**
 * Fixtures pour la checklist QA « Mise à jour du 5 août 2026 » — uniquement les cas où la
 * donnée ne peut pas raisonnablement se créer en 2 clics pendant le test lui-même (score déjà
 * joué dans le passé, quota d'alertes déjà presque atteint, compte jetable pour la suppression
 * RGPD). Les autres cas de la checklist (alertes ponctuelles simples, filtres, admin, légal,
 * plateforme…) se testent avec les comptes déjà seedés par `seed.ts` — rien à ajouter ici.
 *
 * Couvre :
 *  - AGD-1 « Résultat à saisir, à confirmer » : une réservation classée + une amicale, toutes
 *    deux déjà jouées (dans le passé), 4 joueurs, aucun match encore saisi.
 *  - AGD-3 « Alerte récurrente et quotas séparés » : un compte dédié `qa.alertes@palova.fr`
 *    déjà à 3/3 alertes ponctuelles et 1/2 récurrente — il suffit de créer LA récurrente du test
 *    (lundi/mercredi 8h-9h) pour atteindre 2/2 et pouvoir vérifier le refus des deux quotas.
 *  - CPT-2 « Export et suppression RGPD » : un compte OWNER unique d'un club jetable (suppression
 *    doit être BLOQUÉE) + un compte joueur jetable sans rôle (suppression doit RÉUSSIR) — jamais
 *    un compte de seed utile (cf. l'avertissement de la checklist elle-même).
 *
 * ⚠️ N'utilise QUE les comptes déjà créés par `npm run db:seed` (test@/owner@/admin@/joueur@) —
 * lance ce seed AVANT si ce n'est pas déjà fait.
 *
 * Rejouable :
 *  - Les 2 réservations AGD-1 ont un id fixe (upsert) : rejouer ne duplique rien et ne touche
 *    pas à un éventuel Match déjà saisi dessus pendant le test.
 *  - Les alertes AGD-3 sont recréées à chaque passage (compte dédié, jamais de saisie manuelle
 *    à préserver dessus) : rejouer remet le quota pile à 3/3 + 1/2, prêt à retester.
 *  - Les comptes jetables CPT-2 sont upsertés par email ; si l'un a été supprimé (RGPD), la
 *    suppression change son email (`deleted-...@deleted.palova.invalid`), donc rejouer ce script
 *    en recrée un tout neuf, jamais le compte anonymisé.
 *
 * Lancement (dossier backend/) :  npx ts-node prisma/seed-qa-fixtures.ts
 *                             ou :  npm run db:seed:qa-fixtures
 */
import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { DateTime } from 'luxon';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const TZ = 'Europe/Paris';
const CLUB_ID = 'club-demo';

/** Date à J+`days` (négatif = passé), à `hour`h pile, heure de Paris. */
function parisAt(days: number, hour: number, minute = 0): Date {
  return DateTime.now().setZone(TZ).plus({ days }).set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Fixtures QA réservées au dev — ne jamais lancer ce script en production.');
  }

  const club = await prisma.club.findUnique({ where: { id: CLUB_ID } });
  if (!club) throw new Error(`Club ${CLUB_ID} introuvable — lance d'abord "npm run db:seed".`);

  const [test, owner, admin, joueur] = await Promise.all(
    ['test@palova.fr', 'owner@palova.fr', 'admin@palova.fr', 'joueur@palova.fr'].map((email) =>
      prisma.user.findUniqueOrThrow({ where: { email } }).catch(() => {
        throw new Error(`Compte ${email} introuvable — lance d'abord "npm run db:seed".`);
      })),
  );
  const [court1, court2] = await Promise.all([
    prisma.resource.findUniqueOrThrow({ where: { id: 'court-1' } }),
    prisma.resource.findUniqueOrThrow({ where: { id: 'court-2' } }),
  ]);

  const hashedPassword = await bcrypt.hash('password123', 10);

  // ---------------------------------------------------------------------
  // AGD-1 — une classée + une amicale, déjà jouées, jamais saisies
  // ---------------------------------------------------------------------
  async function upsertPlayedReservation(id: string, resourceId: string, court: { price: Prisma.Decimal }, daysAgo: number, competitive: boolean) {
    const start = parisAt(-daysAgo, 18);
    const end = parisAt(-daysAgo, 19, 30);
    await prisma.reservation.upsert({
      where: { id },
      update: { startTime: start, endTime: end, status: 'CONFIRMED', competitive, totalPrice: court.price },
      create: {
        id, resourceId, userId: test.id, startTime: start, endTime: end,
        status: 'CONFIRMED', type: 'COURT', visibility: 'PRIVATE', competitive,
        title: 'Partie (fixture QA)', totalPrice: court.price,
      },
    });
    const share = court.price.div(4);
    const players: Array<{ user: typeof test; team: number; slot: number; isOrganizer: boolean }> = [
      { user: test, team: 1, slot: 0, isOrganizer: true },
      { user: owner, team: 1, slot: 1, isOrganizer: false },
      { user: joueur, team: 2, slot: 0, isOrganizer: false },
      { user: admin, team: 2, slot: 1, isOrganizer: false },
    ];
    for (const p of players) {
      await prisma.reservationParticipant.upsert({
        where: { reservationId_userId: { reservationId: id, userId: p.user.id } },
        update: { team: p.team, slot: p.slot },
        create: { reservationId: id, userId: p.user.id, isOrganizer: p.isOrganizer, share, team: p.team, slot: p.slot },
      });
    }
  }

  await upsertPlayedReservation('qa-agd1-classee', court1.id, court1, 2, true);
  await upsertPlayedReservation('qa-agd1-amicale', court2.id, court2, 3, false);

  // ---------------------------------------------------------------------
  // AGD-3 — compte dédié déjà proche des quotas (3/3 ponctuelles, 1/2 récurrente)
  // ---------------------------------------------------------------------
  const qaAlertes = await prisma.user.upsert({
    where: { email: 'qa.alertes@palova.fr' },
    update: { emailVerified: true },
    create: { email: 'qa.alertes@palova.fr', password: hashedPassword, firstName: 'QA', lastName: 'Alertes', emailVerified: true },
  });
  await prisma.clubMembership.upsert({
    where: { userId_clubId: { userId: qaAlertes.id, clubId: club.id } },
    update: { status: 'ACTIVE' },
    create: { userId: qaAlertes.id, clubId: club.id, status: 'ACTIVE' },
  });
  // Compte dédié à cette seule fixture : jamais d'alerte créée à la main dessus, donc on peut
  // repartir de zéro à chaque passage sans perdre le travail du testeur.
  await prisma.matchAlert.deleteMany({ where: { userId: qaAlertes.id, clubId: club.id } });
  for (let i = 0; i < 3; i++) {
    await prisma.matchAlert.create({
      data: {
        userId: qaAlertes.id, clubId: club.id, recurring: false,
        windowStart: parisAt(2 + i, 18), windowEnd: parisAt(2 + i, 19, 30),
      },
    });
  }
  await prisma.matchAlert.create({
    data: {
      userId: qaAlertes.id, clubId: club.id, recurring: true,
      daysOfWeek: [2, 4], fromHm: '18:00', toHm: '19:30', endsAt: null,
    },
  });

  // ---------------------------------------------------------------------
  // CPT-2 — un compte bloqué (OWNER unique d'un club jetable) + un compte librement supprimable
  // ---------------------------------------------------------------------
  const qaClub = await prisma.club.upsert({
    where: { slug: 'qa-club-jetable' },
    update: {},
    create: { slug: 'qa-club-jetable', name: 'Club QA (jetable)', address: 'Fixture QA — sans usage réel' },
  });
  const qaBloquee = await prisma.user.upsert({
    where: { email: 'qa.suppression.bloquee@palova.fr' },
    update: { emailVerified: true },
    create: { email: 'qa.suppression.bloquee@palova.fr', password: hashedPassword, firstName: 'QA', lastName: 'Bloquée', emailVerified: true },
  });
  await prisma.clubMember.upsert({
    where: { userId_clubId: { userId: qaBloquee.id, clubId: qaClub.id } },
    update: { role: 'OWNER' },
    create: { userId: qaBloquee.id, clubId: qaClub.id, role: 'OWNER' },
  });

  const qaJetable = await prisma.user.upsert({
    where: { email: 'qa.suppression.ok@palova.fr' },
    update: { emailVerified: true },
    create: { email: 'qa.suppression.ok@palova.fr', password: hashedPassword, firstName: 'QA', lastName: 'Jetable', emailVerified: true },
  });
  await prisma.clubMembership.upsert({
    where: { userId_clubId: { userId: qaJetable.id, clubId: club.id } },
    update: { status: 'ACTIVE' },
    create: { userId: qaJetable.id, clubId: club.id, status: 'ACTIVE' },
  });

  console.log('✔ Fixtures QA prêtes (mot de passe = password123 pour les comptes qa.*).\n');
  console.log('AGD-1 — Résultat à saisir / à confirmer / amicale non relancée');
  console.log('  Classée (à saisir)  : test@ + owner@ (Éq.1) vs joueur@ + admin@ (Éq.2), terrain 1, il y a 2 jours.');
  console.log('  Amicale (manuelle)  : mêmes joueurs, terrain 2, il y a 3 jours — absente de "Résultats à saisir".');
  console.log('  → connecte-toi en test@palova.fr, saisis le score, confirme depuis joueur@palova.fr.\n');
  console.log('AGD-3 — Alerte récurrente et quotas séparés');
  console.log('  Compte  qa.alertes@palova.fr  : déjà 3/3 alertes ponctuelles, 1/2 récurrente (mardi+jeudi 18h-19h30).');
  console.log('  → crée la récurrente "lundi+mercredi 8h-9h" du test (passe à 2/2), puis vérifie le refus');
  console.log('    d\'une 4e ponctuelle et d\'une 3e récurrente.\n');
  console.log('CPT-2 — Export et suppression RGPD');
  console.log('  qa.suppression.bloquee@palova.fr : OWNER unique de "Club QA (jetable)" → suppression REFUSÉE.');
  console.log('  qa.suppression.ok@palova.fr      : simple membre de Padel Arena Paris → suppression doit RÉUSSIR.');
}

main().finally(() => prisma.$disconnect());
