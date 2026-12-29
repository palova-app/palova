import { cronOnce } from './cronLock';
import { issueAllPlatformFeeInvoices } from '../services/caisse/platformFeeInvoice.service';
import { reportError } from '../observability/reportError';

/**
 * Le 1er du mois à 05:00 (Paris) : émet les factures des frais de réservation en ligne du mois
 * précédent pour chaque club concerné. Idempotent (une facture par club et par mois) ; la page
 * « Frais Palova » émet aussi à la volée une facture manquante.
 */
export function startPlatformFeeInvoiceJob(): void {
  cronOnce('platform-fee:invoices', 3600, '0 5 1 * *', async () => {
    try { await issueAllPlatformFeeInvoices(new Date()); }
    catch (e) { reportError(e, { source: 'platformFeeInvoice.job' }); }
  }, { timezone: 'Europe/Paris' });
}
