import { Router, Response, NextFunction } from 'express';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { packageService, accountingService, insightsService, cashSessionService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Caisse du jour & tickets CE ---
router.get('/caisse', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const date = asString(req.query.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void res.status(400).json({ error: 'date doit être YYYY-MM-DD' });
    res.json(await packageService.dailySummary(req.membership!.clubId, date));
  } catch (e) { handleError(e, res, next); }
});
router.get('/caisse/vouchers/page', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const status = asString(req.query.status);
    if (status && status !== 'PENDING_REIMBURSEMENT' && status !== 'REIMBURSED') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await packageService.vouchersPage(req.membership!.clubId,
      (status || undefined) as 'PENDING_REIMBURSEMENT' | 'REIMBURSED' | undefined,
      asString(req.query.cursor) || undefined, req.query.limit === undefined ? 20 : Number(req.query.limit)));
  } catch (e) { handleError(e, res, next); }
});
router.get('/caisse/vouchers', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const status = asString(req.query.status);
    if (status && status !== 'PENDING_REIMBURSEMENT' && status !== 'REIMBURSED') {
      return void res.status(400).json({ error: 'status invalide' });
    }
    res.json(await packageService.listVouchers(req.membership!.clubId, (status || undefined) as 'PENDING_REIMBURSEMENT' | 'REIMBURSED' | undefined));
  } catch (e) { handleError(e, res, next); }
});
router.patch('/payments/:id/voucher', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const status = asString(req.body.status);
    if (status !== 'PENDING_REIMBURSEMENT' && status !== 'REIMBURSED') {
      return void res.status(400).json({ error: 'status invalide' });
    }
    res.json(await packageService.setVoucherStatus(asString(req.params.id), req.membership!.clubId, status));
  } catch (e) { handleError(e, res, next); }
});

// --- Tableau de bord : l'étage « Votre club » ---
//
// ⚠️ Un endpoint PAR BLOC, et pas un seul qui rendrait tout. La carte d'occupation est la
// requête lourde (huit semaines de réservations) et ne doit pas retarder les autres ; et la
// règle de cet écran est déjà qu'un bloc en panne ne mange pas les autres — un payload unique
// éteindrait la page entière sur la panne du bloc le plus fragile.
router.get('/insights/occupancy', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await insightsService.occupancy(req.membership!.clubId, new Date()));
  } catch (e) { handleError(e, res, next); }
});

// Reste ouvert au comptoir : la fiche membre l'est déjà, et c'est le comptoir qui décroche
// le téléphone pour rappeler un habitué qui ne vient plus.
router.get('/insights/members', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await insightsService.members(req.membership!.clubId, new Date()));
  } catch (e) { handleError(e, res, next); }
});

// ⚠️ ADMIN, et ce n'est pas un durcissement gratuit : la barre de gauche cache « Comptabilité »
// au staff, et hiérarchiser ne doit jamais rendre visible ce qu'un autre écran masque (règle
// posée au regroupement de la barre admin, 2026-08-04).
// (`/accounting/summary` reste STAFF pour sa propre raison, écrite au-dessus d'elle : « Ventes
// & journée », ouverte à tout le comptoir, l'appelle pour sa courbe 7 jours. Un écran n'est
// pas un chiffre.)
router.get('/insights/revenue', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await insightsService.revenue(req.membership!.clubId, new Date()));
  } catch (e) { handleError(e, res, next); }
});

// --- Comptabilité mensuelle ---
// ⚠️ Reste STAFF, et ce n'est PAS un oubli — ne pas la « durcir en ADMIN » pour l'aligner sur
// la page `/admin/comptabilite`, qui se réserve aux administrateurs. « Ventes & journée »
// (`/admin/caisse`, ouverte à tout le comptoir) appelle cette même route pour sa courbe 7 jours :
// la passer ADMIN rendrait un 403 silencieux au staff au milieu de sa caisse. Le gate de la
// page comptabilité protège un ÉCRAN, pas ce chiffre. `/accounting/export`, lui, est ADMIN.
router.get('/accounting/summary', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const year = Number(asString(req.query.year)); const month = Number(asString(req.query.month));
    res.json(await accountingService.monthlySummary(req.membership!.clubId, year, month));
  } catch (e) { handleError(e, res, next); }
});
// ⚠️ ADMIN, contrairement au récap : ce n'est pas un chiffre du comptoir. Il dit ce que le
// club doit encore en prestations et ce qu'il touchera le mois prochain — de la structure,
// pas de la caisse du jour.
router.get('/accounting/commitments', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await accountingService.outstandingCommitments(req.membership!.clubId));
  } catch (e) { handleError(e, res, next); }
});
// --- Journée de caisse (le Z du soir) ---
// ⚠️ STAFF : c'est le geste du COMPTOIR, pas de la structure. Le réserver aux admins
// obligerait à appeler le gérant à 22 h pour fermer la caisse.
router.get('/cash-session', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await cashSessionService.getDay(req.membership!.clubId, asString(req.query.date)));
  } catch (e) { handleError(e, res, next); }
});
router.get('/cash-session/history', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await cashSessionService.history(req.membership!.clubId, asString(req.query.date),
      asString(req.query.cursor) || undefined, req.query.limit === undefined ? 20 : Number(req.query.limit)));
  } catch (e) { handleError(e, res, next); }
});
router.post('/cash-session/open', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { date, openingFloatCents } = req.body as { date?: string; openingFloatCents?: number };
    res.json(await cashSessionService.open(
      req.membership!.clubId, String(date ?? ''), openingFloatCents as number, req.user?.id ?? null, req.body.expectedVersion));
  } catch (e) { handleError(e, res, next); }
});
router.post('/cash-session/close', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { date, countedCashCents, note } = req.body as { date?: string; countedCashCents?: number; note?: string };
    res.json(await cashSessionService.close(
      req.membership!.clubId, String(date ?? ''), countedCashCents as number, note ?? null, req.user?.id ?? null, req.body.expectedVersion));
  } catch (e) { handleError(e, res, next); }
});
// Rouvrir une journée signée est un geste d'ADMIN ; la signature est conservée au journal.
router.post('/cash-session/reopen', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { date } = req.body as { date?: string };
    res.json(await cashSessionService.reopen(req.membership!.clubId, String(date ?? ''), req.user!.id, req.body.note ?? null, req.body.expectedVersion));
  } catch (e) { handleError(e, res, next); }
});
router.get('/cash-sessions', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ sessions: await cashSessionService.listClosed(
      req.membership!.clubId, asString(req.query.from), asString(req.query.to)) });
  } catch (e) { handleError(e, res, next); }
});

// Taux de TVA du club — ADMIN, comme tout ce qui touche à la structure comptable.
router.get('/accounting/vat-rates', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ rates: await accountingService.listVatRates(req.membership!.clubId) });
  } catch (e) { handleError(e, res, next); }
});
router.put('/accounting/vat-rates', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const rates = (req.body as { rates?: unknown }).rates;
    if (!Array.isArray(rates)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json({ rates: await accountingService.setVatRates(req.membership!.clubId, rates) });
  } catch (e) { handleError(e, res, next); }
});
router.get('/accounting/export', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const from = asString(req.query.from); const to = asString(req.query.to);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return void res.status(400).json({ error: 'from/to YYYY-MM-DD requis' });
    // Format inconnu ⇒ journal : un export qui échouerait sur une faute de frappe de paramètre
    // serait pire que le format par défaut.
    const format = asString(req.query.format) === 'recap' ? 'recap' as const : 'journal' as const;
    const csv = await accountingService.exportCsv(req.membership!.clubId, from, to, format);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${format}_${from}_${to}.csv"`);
    res.send(csv);
  } catch (e) { handleError(e, res, next); }
});


export default router;
