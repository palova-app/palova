import { cronOnce } from './cronLock';
import { prisma } from '../db/prisma';
import { listDemoClubIds, resetDemoClub } from '../services/prospectDemo/reset';
import { demoPasswordsFromEnv, DemoPasswords } from '../services/prospectDemo/passwords';
import { reportError } from '../observability/reportError';

/**
 * Remet toutes les démonstrations à neuf. Rend le nombre de clubs effectivement rejoués.
 *
 * ⚠️ **En série, et un échec n'arrête pas la passe** : le décor d'un club ne doit pas dépendre
 * de la santé de celui d'à côté. Une passe qui s'arrête au premier échec laisse toutes les
 * démonstrations suivantes sales, sans que rien ne le dise.
 *
 * ⚠️ **Sans `DEMO_PASSWORD`, on ne fait rien et on ne lève pas** : un environnement sans
 * démonstration ne doit pas voir une tâche échouer toutes les nuits dans ses journaux.
 */
export async function runDemoReset(): Promise<number> {
  let passwords: DemoPasswords;
  try {
    passwords = demoPasswordsFromEnv();
  } catch {
    return 0;
  }

  const clubIds = await listDemoClubIds(prisma);
  let done = 0;
  for (const clubId of clubIds) {
    try {
      await resetDemoClub(prisma, clubId, passwords);
      done++;
    } catch (e) {
      reportError(e, { source: 'demo:reset', clubId });
    }
  }
  return done;
}

export function startDemoResetJob(): void {
  // ⚠️ `ttlSeconds` = 3600 : inférieur à la période (24 h) et supérieur à la durée de la passe
  // (~40 s par club, soit un quart d'heure à vingt démonstrations). Un TTL plus court laisserait
  // deux workers rejouer le même décor en même temps.
  cronOnce('demo:reset', 3600, '0 3 * * *', async () => {
    const n = await runDemoReset();
    if (n > 0) console.log(`[demo] ${n} démonstration(s) remise(s) à neuf`);
  }, { timezone: 'Europe/Paris' });
}
