import { Router, Response, NextFunction } from 'express';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { clubService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Membres (fichier-membres du club) ---

router.get('/members', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await clubService.listMembers(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

// Ajout d'un membre par email (compte joueur existant requis).
router.post('/members', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.body.email) return void res.status(400).json({ error: 'email requis' });
    res.status(201).json(await clubService.addMemberByEmail(req.membership!.clubId, req.body.email));
  } catch (err) { handleError(err, res, next); }
});

// Création directe d'un membre (crée le compte + l'adhésion ; renvoie un mdp temporaire).
// ⚠️ L'adresse est exigée ICI, pas dans le service : la SAISIE manuelle d'un membre sans email
// serait une faute de frappe, alors que l'IMPORT d'un fichier adhérents en est plein (les
// enfants de l'école). Le service pose alors une adresse sur un domaine bloqué au transport.
router.post('/members/create', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { firstName, lastName, email, phone, membershipNo, birthDate, sex } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.status(201).json(await clubService.createMember(req.membership!.clubId, { firstName, lastName, email, phone, membershipNo, birthDate, sex }));
  } catch (err) { handleError(err, res, next); }
});

/**
 * Import du fichier adhérents (export ADOC, ou n'importe quel tableur).
 *
 * ⚠️ Le client envoie un TABLEAU JSON de lignes, pas un fichier : le parsing vit côté client
 * (`frontend/lib/admin/membersImport.ts`, pur et testable), ce qui évite tout téléversement à traiter
 * ici. Chaque ligne est revalidée par le service — le client n'est qu'un aperçu.
 * ⚠️ Rang ADMIN : constituer le fichier membres n'est pas un geste de comptoir.
 */
router.post('/members/import', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.status(200).json(await clubService.importMembers(req.membership!.clubId, req.body?.rows));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/members/:id/blocked', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body.blocked !== 'boolean') return void res.status(400).json({ error: 'blocked (boolean) requis' });
    res.json(await clubService.setMemberBlocked(req.membership!.clubId, asString(req.params.id), req.body.blocked));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/members/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { isSubscriber, membershipNo, status, note, phone, firstName, lastName, birthDate, sex, address, postalCode, city, pseudo } = req.body;
    res.json(await clubService.updateMembership(
      req.membership!.clubId, asString(req.params.id),
      { isSubscriber, membershipNo, status, note, phone, firstName, lastName, birthDate, sex, address, postalCode, city, pseudo },
      req.user!.id,
    ));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/members/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await clubService.removeMember(req.membership!.clubId, asString(req.params.id));
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});


export default router;
