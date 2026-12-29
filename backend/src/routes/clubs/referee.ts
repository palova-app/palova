import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { MarkTablePresence } from '../../services/tournament/tournament.service';
import { groupChatService } from '../../services/chat/groupChat.service';
import { ConvocationService } from '../../services/tournamentDraw/convocation.service';
import { ensureActiveMembership } from '../../services/club/membership';
import { tournamentService, tournamentDrawService, messaging, eventService, handleError, asString } from './shared';

const router = Router();
const convocationService = new ConvocationService();

// --- Espace juge-arbitre : le J/A voit et gère SES tournois (gate = facette + propriété, PAS un rôle) ---

/**
 * Réglage de disponibilité au contact — lu/écrit depuis l'espace Arbitrage.
 * Étage 1 seul (facette) : pas d'épreuve en jeu, donc pas d'assertRefereeOwnsTournament.
 *
 * Ouvert aux DEUX facettes : la colonne `refereeContactPolicy` gouverne aussi bien les
 * tournois qu'on arbitre que les animations qu'on organise (décision produit du 28/07).
 * Sans ça, un organisateur non juge-arbitre resterait cloué au défaut AFTER_DEADLINE —
 * soit joignable seulement quelques heures avant son event, ce qui vide le bouton
 * « Contacter » de son sens. La route reste refusée à qui n'a aucune des deux facettes.
 */
async function assertHostFacet(clubId: string, userId: string): Promise<void> {
  const [isReferee, isOrganizer] = await Promise.all([
    tournamentService.resolveReferee(clubId, userId),
    eventService.resolveOrganizer(clubId, userId),
  ]);
  if (!isReferee && !isOrganizer) throw new Error('NOT_A_HOST');
}

router.get('/:slug/me/referee/contact-policy', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    await assertHostFacet(clubId, req.user!.id);
    res.json(await tournamentService.getRefereeContactPolicy(clubId, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/:slug/me/referee/contact-policy', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    await assertHostFacet(clubId, req.user!.id);
    // Patch partiel : on ne recopie QUE les clés réellement présentes. Poser
    // `{ policy: undefined }` ferait écrire un no-op silencieux côté service.
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: { policy?: string; messaging?: unknown; phone?: unknown; email?: unknown } = {};
    if ('policy' in body) patch.policy = asString(body.policy);
    if ('messaging' in body) patch.messaging = body.messaging;
    if ('phone' in body) patch.phone = body.phone;
    if ('email' in body) patch.email = body.email;
    res.json(await tournamentService.setRefereeContact(clubId, req.user!.id, patch));
  } catch (err) { handleError(err, res, next); }
});

// Réglages par défaut du J/A (recopiés sur chaque tournoi où il est désigné).
// 403 NOT_A_REFEREE sans la facette : un organisateur d'events n'a pas de liste de paires.
router.get('/:slug/me/referee/defaults', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    res.json(await tournamentService.getRefereeDefaults(clubId, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/:slug/me/referee/defaults', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    const body = (req.body ?? {}) as Record<string, unknown>;
    res.json(await tournamentService.setRefereeDefaults(clubId, req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});

// Tournois du J/A (?scope=upcoming|past). 403 NOT_A_REFEREE sans la facette.
// ensureActiveMembership : le J/A devient membre actif (idempotent), comme côté coach.
router.get('/:slug/me/referee/tournaments', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    const scope = asString(req.query.scope) === 'past' ? 'past' : 'upcoming';
    res.json(await tournamentService.listRefereeTournaments(clubId, req.user!.id, scope));
  } catch (err) { handleError(err, res, next); }
});

// Roster d'un tournoi du J/A.
router.get('/:slug/me/referee/tournaments/:id/registrations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    res.json(await tournamentService.refereeListRegistrations(clubId, req.user!.id, asString(req.params.id)));
  } catch (err) { handleError(err, res, next); }
});

/**
 * Import du fichier d'inscriptions par le J/A — le geste qui lui évite de ressaisir quarante
 * binômes à la main.
 *
 * ⚠️ Le parsing du fichier vit côté client (`frontend/lib/tournament/registrationsImport.ts`, pur et
 * testable) : rien à téléverser ici, on reçoit un TABLEAU de lignes déjà découpées. Le service
 * revalide chacune — le client n'est qu'un aperçu.
 */
router.post('/:slug/me/referee/tournaments/:id/registrations/import', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    // ⚠️ La garde « ce tournoi est bien le SIEN » passe par le même helper que les autres
    // gestes du J/A : sans elle, un J/A remplirait le tableau d'un confrère.
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    res.json(await tournamentService.importRegistrations(clubId, asString(req.params.id), req.body?.rows));
  } catch (err) { handleError(err, res, next); }
});

// Promotion d'un binôme en attente par le J/A.
router.post('/:slug/me/referee/tournaments/:id/registrations/:regId/promote', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    res.json(await tournamentService.refereePromoteRegistration(clubId, req.user!.id, asString(req.params.id), asString(req.params.regId)));
  } catch (err) { handleError(err, res, next); }
});

// Retrait d'un binôme par le J/A.
router.delete('/:slug/me/referee/tournaments/:id/registrations/:regId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    res.json(await tournamentService.refereeRemoveRegistration(clubId, req.user!.id, asString(req.params.id), asString(req.params.regId)));
  } catch (err) { handleError(err, res, next); }
});

// --- Table de marque du J/A (mêmes gates que les 4 routes ci-dessus, cœur partagé avec le staff — Task 9) ---

// Vue complète de la table de marque (roster + présences + banc + journal récent).
router.get('/:slug/me/referee/tournaments/:id/mark-table', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    res.json(await tournamentService.listMarkTable(clubId, asString(req.params.id)));
  } catch (err) { handleError(err, res, next); }
});

// Journal complet du tournoi (200 dernières entrées), plus récent d'abord.
router.get('/:slug/me/referee/tournaments/:id/mark-table/log', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    res.json(await tournamentService.listMarkTableLog(clubId, asString(req.params.id)));
  } catch (err) { handleError(err, res, next); }
});

// Pointage d'un joueur (présent / absent / non vu).
router.post('/:slug/me/referee/tournaments/:id/registrations/:regId/presence', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const side = asString(req.body?.side);
    const presence = asString(req.body?.presence);
    if (!['CAPTAIN', 'PARTNER'].includes(side) || !['UNSEEN', 'PRESENT', 'ABSENT'].includes(presence)) throw new Error('VALIDATION_ERROR');
    await tournamentService.setPresence(clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', presence as MarkTablePresence, req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Forfait d'un côté d'un binôme (annule l'inscription, place le survivant sur le banc).
router.post('/:slug/me/referee/tournaments/:id/registrations/:regId/forfeit', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const side = asString(req.body?.side);
    if (!['CAPTAIN', 'PARTNER'].includes(side)) throw new Error('VALIDATION_ERROR');
    res.json(await tournamentService.declareForfeit(clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Remplacement d'un côté d'un binôme, sur la même place (même paiement, intouché).
router.post('/:slug/me/referee/tournaments/:id/registrations/:regId/replace', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const side = asString(req.body?.side);
    const newUserId = asString(req.body?.newUserId);
    const releaseWaitlistedRegId = req.body?.releaseWaitlistedRegId ? asString(req.body.releaseWaitlistedRegId) : null;
    if (!['CAPTAIN', 'PARTNER'].includes(side) || !newUserId) throw new Error('VALIDATION_ERROR');
    await tournamentService.replacePlayer(clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', newUserId, req.user!.id, { releaseWaitlistedRegId });
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Écrire à un inscrit depuis la gestion des binômes. Motif de `POST /tournaments/:id/contact-referee` :
// la route pose sa garde métier, puis délègue INTÉGRALEMENT à la messagerie (blocage, co-adhésion
// et rate-limit restent souverains ; seul l'opt-out DM est levé, cf. assertContactableParticipant).
router.post('/:slug/me/referee/tournaments/:id/mark-table/contact', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const userId = asString(req.body?.userId);
    if (!userId) throw new Error('VALIDATION_ERROR');
    const clubSlug = await tournamentService.assertContactableParticipant(clubId, asString(req.params.id), userId);
    res.json(await messaging.getOrCreateConversation(req.user!.id, userId, clubSlug, { bypassOptOut: true }));
  } catch (err) { handleError(err, res, next); }
});

// Ajoute un retardataire au banc (membre actif requis).
router.post('/:slug/me/referee/tournaments/:id/bench', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const userId = asString(req.body?.userId);
    if (!userId) throw new Error('VALIDATION_ERROR');
    await tournamentService.addToBench(clubId, asString(req.params.id), userId, req.user!.id);
    res.status(201).json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Retrait manuel du banc.
router.delete('/:slug/me/referee/tournaments/:id/bench/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    await tournamentService.removeFromBench(clubId, asString(req.params.id), asString(req.params.userId), req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Deux joueurs du banc forment un nouveau binôme.
router.post('/:slug/me/referee/tournaments/:id/bench/pair', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const userAId = asString(req.body?.userAId);
    const userBId = asString(req.body?.userBId);
    if (!userAId || !userBId) throw new Error('VALIDATION_ERROR');
    res.status(201).json(await tournamentService.pairFromBench(clubId, asString(req.params.id), userAId, userBId, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Binôme tardif direct (sans passer par le banc).
router.post('/:slug/me/referee/tournaments/:id/registrations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const captainUserId = asString(req.body?.captainUserId);
    const partnerUserId = asString(req.body?.partnerUserId);
    if (!captainUserId || !partnerUserId) throw new Error('VALIDATION_ERROR');
    res.status(201).json(await tournamentService.addLateRegistration(clubId, asString(req.params.id), captainUserId, partnerUserId, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Promotion d'un binôme en attente depuis la table de marque (journalisée).
router.post('/:slug/me/referee/tournaments/:id/mark-table/registrations/:regId/promote', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    res.json(await tournamentService.markTablePromote(clubId, asString(req.params.id), asString(req.params.regId), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Retrait d'un binôme depuis la table de marque (journalisé).
router.delete('/:slug/me/referee/tournaments/:id/mark-table/registrations/:regId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    res.json(await tournamentService.markTableRemove(clubId, asString(req.params.id), asString(req.params.regId), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Interrupteur du groupe de chat post-clôture (J/A) — active/désactive ; désactiver après
// création ferme le groupe (jamais de réouverture). Cf. GroupChatService.toggleEnabled.
// Pas d'équivalent event ici : la notion de J/A n'existe que pour les tournois.
router.post('/:slug/me/referee/tournaments/:id/group-chat/toggle', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
    await tournamentService.assertRefereeOwnsTournament(asString(req.params.id), clubId, req.user!.id);
    const enabled = !!(req.body as { enabled?: unknown }).enabled;
    await groupChatService.toggleEnabled(clubId, 'tournament', asString(req.params.id), req.user!.id, enabled);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// --- Tableaux TMC du J/A (mêmes gates que la table de marque, cœur partagé avec le staff) ---

/** Gate J/A à 2 étages, factorisé pour les 9 routes /draw*. Renvoie clubId + tournamentId. */
async function refereeDrawGate(req: AuthRequest): Promise<{ clubId: string; tournamentId: string }> {
  const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
  if (!(await tournamentService.resolveReferee(clubId, req.user!.id))) throw new Error('NOT_A_REFEREE');
  const tournamentId = asString(req.params.id);
  await tournamentService.assertRefereeOwnsTournament(tournamentId, clubId, req.user!.id);
  return { clubId, tournamentId };
}

/** Valide le corps d'une saisie de score (mêmes règles que le service, en première ligne). */
function parseScoreBody(body: unknown): { sets?: unknown; winner: number; forfeitTeam?: number } {
  const b = (body ?? {}) as { sets?: unknown; winner?: unknown; forfeitTeam?: unknown };
  const winner = Number(b.winner);
  if (winner !== 1 && winner !== 2) throw new Error('VALIDATION_ERROR');
  const out: { sets?: unknown; winner: number; forfeitTeam?: number } = { winner };
  if (b.sets !== undefined) out.sets = b.sets;
  if (b.forfeitTeam !== undefined) {
    const f = Number(b.forfeitTeam);
    if (f !== 1 && f !== 2) throw new Error('VALIDATION_ERROR');
    out.forfeitTeam = f;
  }
  return out;
}

/** Valide une référence de slot du composeur ({ matchId, slot 1|2 }). */
function parseSlotRef(v: unknown): { matchId: string; slot: 1 | 2 } {
  const r = (v ?? {}) as { matchId?: unknown; slot?: unknown };
  const matchId = asString(r.matchId);
  const slot = Number(r.slot);
  if (!matchId || (slot !== 1 && slot !== 2)) throw new Error('VALIDATION_ERROR');
  return { matchId, slot: slot as 1 | 2 };
}

/** Valide le corps d'une écriture de classements/poids (miroir de admin.ts). */
function parseDrawWeights(body: unknown): {
  regId: string; seedWeight?: number | null;
  captainRankPoints?: number | null; partnerRankPoints?: number | null;
}[] {
  const weights = (body as { weights?: unknown })?.weights;
  if (!Array.isArray(weights)) throw new Error('VALIDATION_ERROR');
  const num = (v: unknown): number | null =>
    v === null || v === undefined || v === '' ? null : Number(v);
  return weights.map((w) => {
    const raw = w as Record<string, unknown>;
    const regId = asString(raw.regId);
    if (!regId) throw new Error('VALIDATION_ERROR');
    const out: {
      regId: string; seedWeight?: number | null;
      captainRankPoints?: number | null; partnerRankPoints?: number | null;
    } = { regId };
    // `undefined` = champ absent = « ne touche pas » ; `null` = « efface ».
    if ('seedWeight' in raw) out.seedWeight = num(raw.seedWeight);
    if ('captainRankPoints' in raw) out.captainRankPoints = num(raw.captainRankPoints);
    if ('partnerRankPoints' in raw) out.partnerRankPoints = num(raw.partnerRankPoints);
    return out;
  });
}

/** Terrain d'un match lancé : texte libre optionnel. */
function parseCourtLabel(body: unknown): string | null {
  const v = (body as { courtLabel?: unknown })?.courtLabel;
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') throw new Error('VALIDATION_ERROR');
  return v;
}

// État complet du tableau (composeur + pilotage).
router.get('/:slug/me/referee/tournaments/:id/draw', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await tournamentDrawService.getDraw(clubId, tournamentId));
  } catch (err) { handleError(err, res, next); }
});

// Classements des joueurs et/ou poids manuel — le service recalcule seedWeight.
router.patch('/:slug/me/referee/tournaments/:id/draw/weights', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.updateSeedWeights(clubId, tournamentId, parseDrawWeights(req.body), req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Le classement final en CSV — la feuille remise au club et à la fédération.
router.get('/:slug/me/referee/tournaments/:id/draw/export', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    const { filename, csv } = await tournamentDrawService.exportRanking(clubId, tournamentId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) { handleError(err, res, next); }
});

// (Re)composition du tableau — mode SEEDED (réglementaire) ou RANDOM (tirage intégral).
router.post('/:slug/me/referee/tournaments/:id/draw/compose', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    const body = req.body as { mode?: unknown; seedCount?: unknown };
    const mode = asString(body?.mode);
    if (mode !== 'SEEDED' && mode !== 'RANDOM') throw new Error('VALIDATION_ERROR');
    // `seedCount` absent = nombre fédéral. Le service valide, le moteur plafonne.
    const seedCount = typeof body?.seedCount === 'number' ? body.seedCount : null;
    await tournamentDrawService.composeDraw(clubId, tournamentId, req.user!.id, { mode, seedCount });
    res.json(await tournamentDrawService.getDraw(clubId, tournamentId));
  } catch (err) { handleError(err, res, next); }
});

// Retouche manuelle : échange de deux équipes réelles du tour 1.
router.post('/:slug/me/referee/tournaments/:id/draw/swap', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    const body = req.body as { a?: unknown; b?: unknown };
    await tournamentDrawService.swapSlots(clubId, tournamentId, req.user!.id, parseSlotRef(body?.a), parseSlotRef(body?.b));
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Lancement du tableau (re-vérifie la fraîcheur, propage les exemptions).
router.post('/:slug/me/referee/tournaments/:id/draw/start', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.startDraw(clubId, tournamentId, req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Abandon d'une composition (retour à NONE).
router.delete('/:slug/me/referee/tournaments/:id/draw', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.discardDraw(clubId, tournamentId, req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Soupape : efface scores et propagation, retour COMPOSING.
router.post('/:slug/me/referee/tournaments/:id/draw/reset', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.resetDraw(clubId, tournamentId, req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Saisie (ou correction) d'un score.
router.put('/:slug/me/referee/tournaments/:id/draw/matches/:matchId/score', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.enterScore(clubId, tournamentId, asString(req.params.matchId), parseScoreBody(req.body), req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Effacement d'un score (?resetDownstream=1 pour la cascade).
router.delete('/:slug/me/referee/tournaments/:id/draw/matches/:matchId/score', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    const resetDownstream = asString(req.query.resetDownstream) === '1';
    await tournamentDrawService.clearScore(clubId, tournamentId, asString(req.params.matchId), { resetDownstream }, req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Format de score — modifiable tant que le tableau n'est pas lancé.
router.patch('/:slug/me/referee/tournaments/:id/draw/score-format', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.setScoreFormat(
      clubId, tournamentId, (req.body as { scoreFormat?: unknown })?.scoreFormat, req.user!.id,
    );
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Couleur de la section pour ce tournoi. ⚠️ Modifiable MÊME tableau lancé (cf. `setPalette`).
router.patch('/:slug/me/referee/tournaments/:id/draw/palette', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.setPalette(clubId, tournamentId, (req.body as { palette?: unknown })?.palette);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Ce que les joueurs voient avant le tournoi (paires + tableau). Modifiable à tout moment.
router.patch('/:slug/me/referee/tournaments/:id/draw/visibility', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.setVisibility(clubId, tournamentId, (req.body ?? {}) as { pairsVisibility?: unknown; drawVisibility?: unknown });
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Lancement d'un match (LIVE) : terrain + horodatage.
router.post('/:slug/me/referee/tournaments/:id/draw/matches/:matchId/start', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.startMatch(
      clubId, tournamentId, asString(req.params.matchId), parseCourtLabel(req.body), req.user!.id,
    );
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Annonce du terrain d'un match à suivre, sans le lancer.
router.patch('/:slug/me/referee/tournaments/:id/draw/matches/:matchId/court', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.announceCourt(clubId, tournamentId, asString(req.params.matchId), parseCourtLabel(req.body));
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Annulation du lancement.
router.delete('/:slug/me/referee/tournaments/:id/draw/matches/:matchId/start', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    await tournamentDrawService.unstartMatch(clubId, tournamentId, asString(req.params.matchId), req.user!.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// --- Convocations : une heure par paire, puis l'envoi (miroir des routes staff). ---
router.get('/:slug/me/referee/tournaments/:id/convocations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await convocationService.getView(clubId, tournamentId));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/me/referee/tournaments/:id/convocations/plan', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await convocationService.plan(clubId, tournamentId, req.body ?? {}));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/me/referee/tournaments/:id/convocations/send', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await convocationService.send(clubId, tournamentId, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});
router.patch('/:slug/me/referee/tournaments/:id/convocations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await convocationService.setAsk(clubId, tournamentId, req.body?.askParticipation));
  } catch (err) { handleError(err, res, next); }
});
router.patch('/:slug/me/referee/tournaments/:id/convocations/:regId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { clubId, tournamentId } = await refereeDrawGate(req);
    res.json(await convocationService.setTime(clubId, tournamentId, asString(req.params.regId), req.body?.at));
  } catch (err) { handleError(err, res, next); }
});

export default router;
