import { Router, Request, Response, NextFunction } from 'express';
import { openSiteOnly } from '../../middleware/closedSite';
import { authMiddleware, AuthRequest, verifyStreamToken, streamToken } from '../../middleware/auth';
import { resolvePreferredSportKey } from '../../services/rating/preferredSport';
import multer from 'multer';
import { SSEService } from '../../services/infra/sse.service';
import { matchCardService } from '../../services/cards/matchCard.service';
import { agendaCardService } from '../../services/cards/agendaCard.service';
import { prisma } from '../../db/prisma';
import { clubService, openMatchService, openMatchChatService, moderationService, openMatchChatImageUpload, handleError, asString } from './shared';

const router = Router();

// Classement des joueurs du club par niveau : lecture PUBLIQUE (membre, non-membre ou anonyme),
// comme /reserver et /open-matches. L'opt-in `showInLeaderboard` de chaque joueur reste le seul
// verrou de ce qui y figure, et la page est `noindex`.
router.get('/:slug/leaderboard', openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Sans session, pas de sport préféré à résoudre : le défaut de `clubLeaderboard` s'applique.
    const sport = req.user
      ? await resolvePreferredSportKey(req.user.id, req.query.sport)
      : (asString(req.query.sport) || undefined);
    res.json(await clubService.clubLeaderboard(asString(req.params.slug), req.user?.id ?? null, sport));
  } catch (err) { handleError(err, res, next); }
});

// Parties ouvertes du club : lecture PUBLIQUE (membre, non-membre ou anonyme).
router.get('/:slug/open-matches', openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchService.listOpenMatches(asString(req.params.slug), req.user?.id ?? null)); }
  catch (err) { handleError(err, res, next); }
});

// Lecture publique d'une partie ouverte (page /parties/[id]).
// pour que ce segment ne soit pas capturé comme un id.
router.get('/:slug/open-matches/:id', openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchService.getOpenMatch(asString(req.params.slug), asString(req.params.id), req.user?.id ?? null)); }
  catch (err) { handleError(err, res, next); }
});

// Carte Open Graph de la partie (aperçu de lien WhatsApp/réseaux) — publique, PNG,
// repli embarqué : ne renvoie JAMAIS d'erreur à un crawler. L'URL est versionnée par
// ?v=<cardVersion> côté consommateur (pur cache-busting, paramètre ignoré ici).
router.get('/:slug/open-matches/:id/card.png', async (req: Request, res: Response) => {
  const filePath = await matchCardService.getMatchCardPath(asString(req.params.slug), asString(req.params.id));
  res.sendFile(filePath, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' } });
});

// Cartes OG d'un tournoi / d'un event : mêmes règles que celle d'une partie — publiques (un
// crawler n'a pas de token), repli embarqué, ne renvoient JAMAIS d'erreur. L'URL est versionnée
// par ?v=<cardVersion> côté consommateur (paramètre ignoré ici).
router.get('/:slug/tournaments/:id/card.png', async (req: Request, res: Response) => {
  const filePath = await agendaCardService.getTournamentCardPath(asString(req.params.slug), asString(req.params.id));
  res.sendFile(filePath, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' } });
});

router.get('/:slug/events/:id/card.png', async (req: Request, res: Response) => {
  const filePath = await agendaCardService.getEventCardPath(asString(req.params.slug), asString(req.params.id));
  res.sendFile(filePath, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' } });
});

router.post('/:slug/open-matches/:id/join', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Body additif { team?, slot?, settle?, packageId? } : place ciblée (tap sur une place
    // libre) et mode de règlement. Sans team → join historique ; sans settle → règlement au
    // club (comportement historique, compatible avec le front actuel qui n'envoie pas encore
    // ce champ). `PACKAGE` règle sur-le-champ avec un carnet/porte-monnaie — packageId requis.
    const body = (req.body ?? {}) as { team?: unknown; slot?: unknown; settle?: unknown; packageId?: unknown };
    const target = body.team !== undefined && body.team !== null
      ? { team: Number(body.team), slot: body.slot === undefined || body.slot === null ? undefined : Number(body.slot) }
      : undefined;
    const settlement =
      body.settle === 'PACKAGE' && typeof body.packageId === 'string' && body.packageId
        ? { settle: 'PACKAGE' as const, packageId: body.packageId }
        : body.settle === 'ONLINE' ? { settle: 'ONLINE' as const }
        : { settle: 'CLUB' as const };
    res.json(await openMatchService.joinOpenMatch(asString(req.params.slug), asString(req.params.id), req.user!.id, target, settlement));
  }
  catch (err) { handleError(err, res, next); }
});

// Confirme le règlement en ligne de la part d'un joueur qui vient de rejoindre une partie.
// Doublon volontaire du webhook : le client confirme au retour de Stripe pour que l'écran se
// mette à jour tout de suite, le webhook rattrape si l'onglet se ferme. Les deux sont idempotents.
// Passe par la variante ...FromClient, qui vérifie le PaymentIntent auprès de Stripe : l'entrée
// est ici entièrement choisie par l'appelant (id du participant résolu ci-dessous + chaîne de
// body). `typeof === 'string'` et pas un simple test de vérité : `[]` est truthy et se réduisait
// en chaîne vide, faisant écrire un Payment sans identifiant Stripe exploitable (même piège que
// tournaments.ts).
// Le lookup du participant reste ICI (scoped reservationId+userId, donne un 404 propre et
// bon marché avant tout appel Stripe) ; la vérification du PaymentIntent au niveau service est
// une seconde couche de défense, pas un doublon inutile.
router.post('/:slug/open-matches/:id/participants/me/confirm-payment', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { stripePaymentIntentId } = req.body as { stripePaymentIntentId?: unknown };
    if (typeof stripePaymentIntentId !== 'string' || !stripePaymentIntentId) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    const participant = await prisma.reservationParticipant.findUnique({
      where: { reservationId_userId: { reservationId: asString(req.params.id), userId: req.user!.id } },
      select: { id: true },
    });
    if (!participant) return void res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND' });
    await openMatchService.confirmParticipantPaymentFromClient(participant.id, req.user!.id, stripePaymentIntentId);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

router.delete('/:slug/open-matches/:id/join', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchService.leaveOpenMatch(asString(req.params.slug), asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

router.delete('/:slug/open-matches/:id/participants/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchService.removeOpenMatchPlayer(asString(req.params.slug), asString(req.params.id), req.user!.id, asString(req.params.userId))); }
  catch (err) { handleError(err, res, next); }
});

router.post('/:slug/open-matches/:id/participants', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Place visée sur le mini-terrain : jugée telle quelle sur une partie genrée (cf. service).
    const { team, slot } = (req.body ?? {}) as { team?: unknown; slot?: unknown };
    if (team !== undefined && team !== 1 && team !== 2) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    if (slot !== undefined && (!Number.isInteger(slot) || (slot as number) < 0)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await openMatchService.addOpenMatchPlayer(
      asString(req.params.slug), asString(req.params.id), req.user!.id,
      asString((req.body as { userId?: unknown }).userId),
      { team: team as 1 | 2 | undefined, slot: slot as number | undefined },
    ));
  }
  catch (err) { handleError(err, res, next); }
});

// Réorganisation des équipes par l'organisateur (tap-to-swap) — chemin plus spécifique que /:userId (DELETE), pas de collision.
router.post('/:slug/open-matches/:id/participants/teams', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body as { teams?: Record<string, number>; slots?: Record<string, number> };
    res.json(await openMatchService.setTeams(asString(req.params.slug), asString(req.params.id), req.user!.id, body.teams ?? {}, body.slots));
  }
  catch (err) { handleError(err, res, next); }
});

// Chat de la partie ouverte (tout membre connecté).
router.get('/:slug/open-matches/:id/chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchChatService.listMessages(asString(req.params.slug), asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/open-matches/:id/chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await openMatchChatService.postMessage(asString(req.params.slug), asString(req.params.id), req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/open-matches/:id/chat/images', authMiddleware, (req: AuthRequest, res: Response, next: NextFunction) => {
  openMatchChatImageUpload.single('image')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return void res.status(400).json({ error: 'Image trop lourde (5 Mo max)' });
        return next(err as Error);
      }
      if (!req.file) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      const caption = typeof (req.body as { body?: unknown })?.body === 'string' ? (req.body as { body: string }).body : '';
      res.json(await openMatchChatService.postImageMessage(asString(req.params.slug), asString(req.params.id), req.user!.id, req.file, caption));
    } catch (e) { handleError(e, res, next); }
  });
});
router.get('/:slug/open-matches/:id/chat/messages/:messageId/image', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  try {
    const { absPath, mime } = await openMatchChatService.imagePathFor(asString(req.params.slug), asString(req.params.id), userId, asString(req.params.messageId));
    res.sendFile(absPath, { dotfiles: 'allow', headers: { 'Content-Type': mime, 'Cache-Control': 'private, no-store' } });
  } catch { res.status(404).end(); }
});
router.patch('/:slug/open-matches/:id/chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await openMatchChatService.editMessage(asString(req.params.slug), asString(req.params.id), req.user!.id, asString(req.params.messageId), body));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/open-matches/:id/chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await openMatchChatService.deleteMessage(asString(req.params.slug), asString(req.params.id), req.user!.id, asString(req.params.messageId))); }
  catch (err) { handleError(err, res, next); }
});

// Réactions emoji — mêmes verbes que la messagerie privée (POST pose, DELETE retire, l'emoji
// en query pour le retrait), les deux idempotents et renvoyant l'état COMPLET du message.
router.post('/:slug/open-matches/:id/chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const emoji = typeof (req.body as { emoji?: unknown }).emoji === 'string' ? (req.body as { emoji: string }).emoji : '';
    res.json(await openMatchChatService.addReaction(asString(req.params.slug), asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/open-matches/:id/chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const emoji = typeof req.query.emoji === 'string' ? req.query.emoji : '';
    res.json(await openMatchChatService.removeReaction(asString(req.params.slug), asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});

// Signalement d'un message du chat (DSA/LCEN) — jamais son propre message, dédup par signaleur.
router.post('/:slug/open-matches/:id/chat/messages/:messageId/report', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body as { reason?: unknown; detail?: unknown };
    const r = await moderationService.reportOpenMatchMessage(
      asString(req.params.slug), asString(req.params.id), asString(req.params.messageId), req.user!.id,
      { reason: body.reason, detail: typeof body.detail === 'string' ? body.detail : null },
    );
    res.json(r);
  } catch (err) { handleError(err, res, next); }
});

// Marquer lu un fil de partie et compter les non-lus vivent désormais sur la boîte de réception
// unique (POST /api/me/inbox/read, GET /api/me/inbox/unread — routes/inbox.ts).

// Flux SSE du chat. EventSource ne pose pas d'en-tête Authorization → token en query, puis garde d'accès.
router.get('/:slug/open-matches/:id/chat/stream', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  try { await openMatchChatService.assertChatAccessPublic(asString(req.params.slug), asString(req.params.id), userId); }
  catch { return void res.status(403).end(); }
  SSEService.getInstance().addMatchClient(asString(req.params.id), userId, res);
});


export default router;
