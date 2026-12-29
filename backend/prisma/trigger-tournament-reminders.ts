/**
 * Déclenche manuellement runReminders() avec un « now » synthétique calé pile dans la
 * fenêtre de chaque rappel — sans dépendre de l'horloge murale ni attendre le cron
 * (toutes les 15 min, aligné sur les quarts d'heure réels). Sert à tester :
 *  - le rappel de clôture d'inscription (J-1) sur « Tournoi de rentrée P100 »
 *  - le rappel jour J (J-1 puis H-2) sur les 2 tournois de démo
 *  - la CRÉATION du groupe de chat post-clôture de « Open Padel du samedi » (déclenchée par
 *    le même job, fenêtre lead=0 exactement à la clôture — cf. reminders.job.ts)
 * Les notifications (cloche + email si SMTP configuré) partent réellement — regarde le
 * compte test@palova.fr (inscrit dans « Tournoi de rentrée P100 », cf. seed-tournaments-demo.ts).
 *
 * Prérequis : npm run db:seed:tournaments-demo (une fois).
 * Lancement (dossier backend/) : npx ts-node prisma/trigger-tournament-reminders.ts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { runReminders, DEADLINE_REMINDER_LEAD_MIN, REMINDER_WINDOWS, REMINDER_PERIOD_MIN } from '../src/jobs/reminders.job';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const T1_NAME = 'Tournoi de rentrée P100';
const T2_NAME = 'Open Padel du samedi';

// Milieu de la tranche [target - lead, target - lead + période] → marge de sécurité.
function nowToHit(target: Date, leadMin: number): Date {
  return new Date(target.getTime() - (leadMin - REMINDER_PERIOD_MIN / 2) * 60000);
}

async function main() {
  const t1 = await prisma.tournament.findFirst({ where: { name: T1_NAME }, select: { registrationDeadline: true, startTime: true } });
  const t2 = await prisma.tournament.findFirst({ where: { name: T2_NAME }, select: { registrationDeadline: true, startTime: true } });
  if (!t1 || !t2) {
    console.log("Tournois de démo introuvables — lance d'abord npm run db:seed:tournaments-demo.");
    return;
  }

  console.log('→ Rappel de clôture d’inscription (J-1) sur « Tournoi de rentrée P100 »...');
  await runReminders(nowToHit(t1.registrationDeadline, DEADLINE_REMINDER_LEAD_MIN));

  console.log('→ Rappel jour J (J-1) sur « Tournoi de rentrée P100 »...');
  await runReminders(nowToHit(t1.startTime, REMINDER_WINDOWS[0].leadMin));

  console.log('→ Création du groupe de chat post-clôture de « Open Padel du samedi »...');
  await runReminders(new Date(t2.registrationDeadline.getTime() + 7 * 60000)); // lead=0 : clôture + 7 min, dans la fenêtre de 15 min

  console.log('→ Rappel jour J (H-2) sur « Open Padel du samedi »...');
  await runReminders(nowToHit(t2.startTime, REMINDER_WINDOWS[1].leadMin));

  console.log('\nTerminé — vérifie la cloche 🔔 de test@palova.fr (et joueur@palova.fr), le groupe de chat sur /tournois/<id de Open Padel du samedi>, et les logs email si le SMTP dev est configuré.');
}

main().finally(() => prisma.$disconnect());
