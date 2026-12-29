import { cronOnce } from './cronLock';
import { PlatformBillingService } from '../services/platformBilling/platformBilling.service';
import { ensurePlatformPrices } from '../services/platformBilling/stripeBilling';

const service = new PlatformBillingService();

export function startPlatformBillingJob(): void {
  // Prix Stripe : best-effort au boot (échoue proprement en dev sans clé réelle).
  ensurePlatformPrices().catch((err) =>
    console.warn('[billing] ensurePlatformPrices ignoré :', (err as Error).message));

  // Nocturne 04:00 Europe/Paris : recompte des membres actifs (jauge /admin/billing).
  cronOnce('billing:refresh', 3600, '0 4 * * *', () => service.refreshAllClubs(new Date()), { timezone: 'Europe/Paris' });

  // Mensuel, le 1er à 04:30 Europe/Paris : snapshots + règles de palier + relances.
  cronOnce('billing:mensuel', 3600, '30 4 1 * *', () => service.runMonthlyEvaluation(new Date()), { timezone: 'Europe/Paris' });
}
