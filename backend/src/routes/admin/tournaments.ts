import { Router, Response, NextFunction } from 'express';
import { ClubScopedRequest } from '../../middleware/requireClubMember';
import { MarkTablePresence } from '../../services/tournament/tournament.service';
import { groupChatService } from '../../services/chat/groupChat.service';
import { ConvocationService } from '../../services/tournamentDraw/convocation.service';
import { tournamentService, tournamentDrawService, messaging, asString, handleError } from './shared';

const router = Router({ mergeParams: true });
const convocationService = new ConvocationService();

// --- Tournois ---
router.get('/tournaments', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.listForAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/tournaments', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await tournamentService.createTournament(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.get('/tournaments/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.getForAdmin(asString(req.params.id), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.patch('/tournaments/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.updateTournament(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/tournaments/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await tournamentService.deleteTournament(asString(req.params.id), req.membership!.clubId); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});
router.patch('/tournaments/:id/registrations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.adminPromoteRegistration(asString(req.params.id), asString(req.params.regId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.delete('/tournaments/:id/registrations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.adminRemoveRegistration(asString(req.params.id), asString(req.params.regId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// --- Table de marque (staff) — même cœur que les routes J/A (clubs.ts), gate STAFF hérité
// du routeur (router.use(authMiddleware, requireClubMember('STAFF')) ci-dessus, pas de
// resolveReferee/propriété ici : tout STAFF+ du club agit sur tous les tournois du club). ---

// Vue complète de la table de marque (roster + présences + banc + journal récent).
router.get('/tournaments/:id/mark-table', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.listMarkTable(req.membership!.clubId, asString(req.params.id))); } catch (e) { handleError(e, res, next); }
});

// Journal complet du tournoi (200 dernières entrées), plus récent d'abord.
router.get('/tournaments/:id/mark-table/log', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.listMarkTableLog(req.membership!.clubId, asString(req.params.id))); } catch (e) { handleError(e, res, next); }
});

// Pointage d'un joueur (présent / absent / non vu).
router.post('/tournaments/:id/registrations/:regId/presence', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const side = asString(req.body?.side);
    const presence = asString(req.body?.presence);
    if (!['CAPTAIN', 'PARTNER'].includes(side) || !['UNSEEN', 'PRESENT', 'ABSENT'].includes(presence)) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    await tournamentService.setPresence(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', presence as MarkTablePresence, req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Forfait d'un côté d'un binôme (annule l'inscription, place le survivant sur le banc).
router.post('/tournaments/:id/registrations/:regId/forfeit', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const side = asString(req.body?.side);
    if (!['CAPTAIN', 'PARTNER'].includes(side)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await tournamentService.declareForfeit(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', req.user!.id));
  } catch (e) { handleError(e, res, next); }
});

// Remplacement d'un côté d'un binôme, sur la même place (même paiement, intouché).
router.post('/tournaments/:id/registrations/:regId/replace', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const side = asString(req.body?.side);
    const newUserId = asString(req.body?.newUserId);
    const releaseWaitlistedRegId = req.body?.releaseWaitlistedRegId ? asString(req.body.releaseWaitlistedRegId) : null;
    if (!['CAPTAIN', 'PARTNER'].includes(side) || !newUserId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    await tournamentService.replacePlayer(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), side as 'CAPTAIN' | 'PARTNER', newUserId, req.user!.id, { releaseWaitlistedRegId });
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Écrire à un inscrit depuis la gestion des binômes (miroir staff de la route J/A).
router.post('/tournaments/:id/mark-table/contact', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = asString(req.body?.userId);
    if (!userId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const clubSlug = await tournamentService.assertContactableParticipant(req.membership!.clubId, asString(req.params.id), userId);
    res.json(await messaging.getOrCreateConversation(req.user!.id, userId, clubSlug, { bypassOptOut: true }));
  } catch (e) { handleError(e, res, next); }
});

// Ajoute un retardataire au banc (membre actif requis).
router.post('/tournaments/:id/bench', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = asString(req.body?.userId);
    if (!userId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    await tournamentService.addToBench(req.membership!.clubId, asString(req.params.id), userId, req.user!.id);
    res.status(201).json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Retrait manuel du banc.
router.delete('/tournaments/:id/bench/:userId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentService.removeFromBench(req.membership!.clubId, asString(req.params.id), asString(req.params.userId), req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Deux joueurs du banc forment un nouveau binôme.
router.post('/tournaments/:id/bench/pair', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userAId = asString(req.body?.userAId);
    const userBId = asString(req.body?.userBId);
    if (!userAId || !userBId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.status(201).json(await tournamentService.pairFromBench(req.membership!.clubId, asString(req.params.id), userAId, userBId, req.user!.id));
  } catch (e) { handleError(e, res, next); }
});

// Binôme tardif direct (sans passer par le banc).
router.post('/tournaments/:id/registrations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const captainUserId = asString(req.body?.captainUserId);
    const partnerUserId = asString(req.body?.partnerUserId);
    if (!captainUserId || !partnerUserId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.status(201).json(await tournamentService.addLateRegistration(req.membership!.clubId, asString(req.params.id), captainUserId, partnerUserId, req.user!.id));
  } catch (e) { handleError(e, res, next); }
});

// Promotion d'un binôme en attente depuis la table de marque (journalisée).
router.post('/tournaments/:id/mark-table/registrations/:regId/promote', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.markTablePromote(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), req.user!.id)); } catch (e) { handleError(e, res, next); }
});

// Retrait d'un binôme depuis la table de marque (journalisé).
router.delete('/tournaments/:id/mark-table/registrations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.markTableRemove(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), req.user!.id)); } catch (e) { handleError(e, res, next); }
});

// Interrupteur du groupe de chat post-clôture (staff) — tournoi. Cf. GroupChatService.toggleEnabled ;
// désactiver après création ferme le groupe (jamais de réouverture).
router.post('/tournaments/:id/group-chat/toggle', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const enabled = !!(req.body as { enabled?: unknown }).enabled;
    await groupChatService.toggleEnabled(req.membership!.clubId, 'tournament', asString(req.params.id), req.user!.id, enabled);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// --- Tableaux TMC (staff) — même cœur que les routes J/A (clubs.ts), gate STAFF hérité. ---

/** Valide le corps d'une saisie de score (miroir de clubs.ts). */
function parseDrawScoreBody(body: unknown): { sets?: unknown; winner: number; forfeitTeam?: number } {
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
function parseDrawSlotRef(v: unknown): { matchId: string; slot: 1 | 2 } {
  const r = (v ?? {}) as { matchId?: unknown; slot?: unknown };
  const matchId = asString(r.matchId);
  const slot = Number(r.slot);
  if (!matchId || (slot !== 1 && slot !== 2)) throw new Error('VALIDATION_ERROR');
  return { matchId, slot: slot as 1 | 2 };
}

/** Valide le corps d'une écriture de classements/poids (miroir de clubs.ts). */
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
router.get('/tournaments/:id/draw', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentDrawService.getDraw(req.membership!.clubId, asString(req.params.id))); } catch (e) { handleError(e, res, next); }
});

/**
 * Import du fichier d'inscriptions (porte du back-office — le miroir de celle du J/A dans
 * `clubs.ts`).
 *
 * ⚠️ **Rang STAFF, comme TOUT le reste du cockpit** (composer le tableau, saisir un score,
 * réinitialiser le tirage). Un premier jet l'avait posé en ADMIN, par analogie avec l'import du
 * fichier adhérents : c'était un bouton mort. Le staff atteint `/admin/tournaments/:id/tableaux`
 * sans restriction (`app/admin/layout.tsx`), il y voyait donc « Importer un fichier » et
 * récoltait un 403 — et surtout un JUGE-ARBITRE, qui n'est même pas de l'équipe du club, peut
 * déjà le faire par l'autre porte. Le même geste ne peut pas demander deux rangs.
 *
 * L'analogie avec le fichier adhérents ne tient pas : créer un joueur EST un geste de comptoir
 * (la Caisse le fait), c'est le fichier du club entier qui est un acte de gérant.
 */
router.post('/tournaments/:id/registrations/import', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await tournamentService.importRegistrations(
      req.membership!.clubId, asString(req.params.id), req.body?.rows,
    ));
  } catch (e) { handleError(e, res, next); }
});

// Classements des joueurs et/ou poids manuel — le service recalcule seedWeight.
router.patch('/tournaments/:id/draw/weights', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.updateSeedWeights(
      req.membership!.clubId, asString(req.params.id), parseDrawWeights(req.body), req.user!.id,
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Le classement final en CSV — la feuille remise au club et à la fédération.
router.get('/tournaments/:id/draw/export', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { filename, csv } = await tournamentDrawService.exportRanking(req.membership!.clubId, asString(req.params.id));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (e) { handleError(e, res, next); }
});

// (Re)composition du tableau — mode SEEDED (réglementaire) ou RANDOM (tirage intégral).
router.post('/tournaments/:id/draw/compose', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body as { mode?: unknown; seedCount?: unknown };
    const mode = asString(body?.mode);
    if (mode !== 'SEEDED' && mode !== 'RANDOM') throw new Error('VALIDATION_ERROR');
    // `seedCount` absent = nombre fédéral. Le service valide, le moteur plafonne.
    const seedCount = typeof body?.seedCount === 'number' ? body.seedCount : null;
    await tournamentDrawService.composeDraw(req.membership!.clubId, asString(req.params.id), req.user!.id, { mode, seedCount });
    res.json(await tournamentDrawService.getDraw(req.membership!.clubId, asString(req.params.id)));
  } catch (e) { handleError(e, res, next); }
});

// Retouche manuelle : échange de deux équipes réelles du tour 1.
router.post('/tournaments/:id/draw/swap', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body as { a?: unknown; b?: unknown };
    await tournamentDrawService.swapSlots(req.membership!.clubId, asString(req.params.id), req.user!.id, parseDrawSlotRef(body?.a), parseDrawSlotRef(body?.b));
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Lancement du tableau.
router.post('/tournaments/:id/draw/start', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.startDraw(req.membership!.clubId, asString(req.params.id), req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Abandon d'une composition (retour à NONE).
router.delete('/tournaments/:id/draw', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.discardDraw(req.membership!.clubId, asString(req.params.id), req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Soupape : efface scores et propagation, retour COMPOSING.
router.post('/tournaments/:id/draw/reset', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.resetDraw(req.membership!.clubId, asString(req.params.id), req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Saisie (ou correction) d'un score.
router.put('/tournaments/:id/draw/matches/:matchId/score', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.enterScore(req.membership!.clubId, asString(req.params.id), asString(req.params.matchId), parseDrawScoreBody(req.body), req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Effacement d'un score (?resetDownstream=1 pour la cascade).
router.delete('/tournaments/:id/draw/matches/:matchId/score', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const resetDownstream = asString(req.query.resetDownstream) === '1';
    await tournamentDrawService.clearScore(req.membership!.clubId, asString(req.params.id), asString(req.params.matchId), { resetDownstream }, req.user!.id);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Format de score — modifiable tant que le tableau n'est pas lancé.
router.patch('/tournaments/:id/draw/score-format', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.setScoreFormat(
      req.membership!.clubId, asString(req.params.id),
      (req.body as { scoreFormat?: unknown })?.scoreFormat, req.user!.id,
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Couleur de la section pour ce tournoi. ⚠️ Modifiable MÊME tableau lancé, contrairement au
// format de score : une couleur ne décide de rien, et c'est le jour J qu'on la juge en vrai.
router.patch('/tournaments/:id/draw/palette', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.setPalette(
      req.membership!.clubId, asString(req.params.id),
      (req.body as { palette?: unknown })?.palette,
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Ce que les joueurs voient avant le tournoi (paires + tableau). Modifiable à tout moment.
router.patch('/tournaments/:id/draw/visibility', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.setVisibility(
      req.membership!.clubId, asString(req.params.id),
      (req.body ?? {}) as { pairsVisibility?: unknown; drawVisibility?: unknown },
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Lancement d'un match (LIVE) : terrain + horodatage.
router.post('/tournaments/:id/draw/matches/:matchId/start', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.startMatch(
      req.membership!.clubId, asString(req.params.id), asString(req.params.matchId),
      parseCourtLabel(req.body), req.user!.id,
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Annonce du terrain d'un match à suivre, sans le lancer.
router.patch('/tournaments/:id/draw/matches/:matchId/court', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.announceCourt(
      req.membership!.clubId, asString(req.params.id), asString(req.params.matchId), parseCourtLabel(req.body),
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// Annulation du lancement.
router.delete('/tournaments/:id/draw/matches/:matchId/start', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await tournamentDrawService.unstartMatch(
      req.membership!.clubId, asString(req.params.id), asString(req.params.matchId), req.user!.id,
    );
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// --- Convocations : une heure par paire, puis l'envoi (miroir des routes J/A). ---
router.get('/tournaments/:id/convocations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await convocationService.getView(req.membership!.clubId, asString(req.params.id))); } catch (e) { handleError(e, res, next); }
});
router.post('/tournaments/:id/convocations/plan', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await convocationService.plan(req.membership!.clubId, asString(req.params.id), req.body ?? {})); } catch (e) { handleError(e, res, next); }
});
router.post('/tournaments/:id/convocations/send', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await convocationService.send(req.membership!.clubId, asString(req.params.id), req.user!.id)); } catch (e) { handleError(e, res, next); }
});
router.patch('/tournaments/:id/convocations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await convocationService.setAsk(req.membership!.clubId, asString(req.params.id), req.body?.askParticipation)); } catch (e) { handleError(e, res, next); }
});
router.patch('/tournaments/:id/convocations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await convocationService.setTime(req.membership!.clubId, asString(req.params.id), asString(req.params.regId), req.body?.at)); } catch (e) { handleError(e, res, next); }
});

export default router;
