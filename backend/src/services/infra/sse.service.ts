import { Response } from 'express';
import { publishBus, onBus } from '../../redis/bus';
import { redis } from '../../redis/client';

/** Les 3 canaux dont on doit savoir qui les regarde (pour ne pas doubler d'un email). */
type PresenceKind = 'match' | 'conversation' | 'groupChat';
// Filet contre les process morts sans fermeture propre : la présence s'oublie d'elle-même.
const PRESENCE_TTL_SEC = 12 * 3600;

export interface SSEEvent {
  type: 'slot_held' | 'slot_confirmed' | 'slot_released' | 'connected';
  resourceId: string;
  reservationId?: string;
  startTime?: string;
  endTime?: string;
  expiresAt?: string;
}

export class SSEService {
  private static instance: SSEService;
  private clients: Map<string, Set<Response>> = new Map();
  private userClients: Map<string, Set<Response>> = new Map();
  // Clients abonnés au fil d'une partie : reservationId -> (Response -> userId).
  // On garde l'userId pour savoir qui regarde le fil en direct (ciblage des notifs).
  private matchClients: Map<string, Map<Response, string>> = new Map();
  // Clients abonnés au fil d'une conversation privée : conversationId -> (Response -> userId).
  private conversationClients: Map<string, Map<Response, string>> = new Map();
  // Clients abonnés au fil d'un groupe de chat (tournoi/event) : groupChatId -> (Response -> userId).
  private groupChatClients: Map<string, Map<Response, string>> = new Map();

  private constructor() {}

  static getInstance(): SSEService {
    if (!SSEService.instance) SSEService.instance = new SSEService();
    return SSEService.instance;
  }

  addClient(resourceId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.clients.has(resourceId)) this.clients.set(resourceId, new Set());
    this.clients.get(resourceId)!.add(res);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.clients.get(resourceId)?.delete(res);
      if (this.clients.get(resourceId)?.size === 0) this.clients.delete(resourceId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected', resourceId })}\n\n`);
  }

  broadcastLocal(resourceId: string, event: SSEEvent): void {
    const clients = this.clients.get(resourceId);
    if (!clients?.size) return;

    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const dead: Response[] = [];

    clients.forEach((res) => {
      try {
        res.write(payload);
      } catch {
        dead.push(res);
      }
    });

    dead.forEach((res) => clients.delete(res));
  }

  getClientCount(resourceId: string): number {
    return this.clients.get(resourceId)?.size ?? 0;
  }

  /** Abonne un client au flux de SES propres notifications (cloche en live). */
  addUserClient(userId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.userClients.has(userId)) this.userClients.set(userId, new Set());
    this.userClients.get(userId)!.add(res);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.userClients.get(userId)?.delete(res);
      if (this.userClients.get(userId)?.size === 0) this.userClients.delete(userId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
  }

  /** Pousse un évènement aux flux ouverts d'un utilisateur (best-effort). */
  notifyUserLocal(userId: string, data: unknown): void {
    const clients = this.userClients.get(userId);
    if (!clients?.size) return;
    const payload = `data: ${JSON.stringify(data)}\n\n`;
    const dead: Response[] = [];
    clients.forEach((res) => { try { res.write(payload); } catch { dead.push(res); } });
    dead.forEach((res) => clients.delete(res));
  }

  getUserClientCount(userId: string): number {
    return this.userClients.get(userId)?.size ?? 0;
  }

  /** Abonne un client au flux d'une partie ouverte (chat temps réel). */
  addMatchClient(reservationId: string, userId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.matchClients.has(reservationId)) this.matchClients.set(reservationId, new Map());
    this.matchClients.get(reservationId)!.set(res, userId);
    this.marquerPresence('match', reservationId, userId);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.matchClients.get(reservationId)?.delete(res);
      if (this.matchClients.get(reservationId)?.size === 0) this.matchClients.delete(reservationId);
      this.retirerPresence('match', reservationId, userId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected', reservationId })}\n\n`);
  }

  /** Diffuse un évènement à tous les clients du fil d'une partie (best-effort). */
  broadcastMatchLocal(reservationId: string, event: unknown): void {
    const clients = this.matchClients.get(reservationId);
    if (!clients?.size) return;
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const dead: Response[] = [];
    clients.forEach((_userId, res) => { try { res.write(payload); } catch { dead.push(res); } });
    dead.forEach((res) => clients.delete(res));
  }

  /** Ensemble des userId actuellement connectés au fil d'une partie. */
  getMatchUserIds(reservationId: string): Set<string> {
    return new Set(this.matchClients.get(reservationId)?.values() ?? []);
  }

  /** Abonne un client au flux d'une conversation privée (messagerie temps réel). */
  addConversationClient(conversationId: string, userId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.conversationClients.has(conversationId)) this.conversationClients.set(conversationId, new Map());
    this.conversationClients.get(conversationId)!.set(res, userId);
    this.marquerPresence('conversation', conversationId, userId);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.conversationClients.get(conversationId)?.delete(res);
      if (this.conversationClients.get(conversationId)?.size === 0) this.conversationClients.delete(conversationId);
      this.retirerPresence('conversation', conversationId, userId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected', conversationId })}\n\n`);
  }

  /** Diffuse un évènement à tous les clients du fil d'une conversation (best-effort). */
  broadcastConversationLocal(conversationId: string, event: unknown): void {
    const clients = this.conversationClients.get(conversationId);
    if (!clients?.size) return;
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const dead: Response[] = [];
    clients.forEach((_userId, res) => { try { res.write(payload); } catch { dead.push(res); } });
    dead.forEach((res) => clients.delete(res));
  }

  /** Ensemble des userId actuellement connectés au fil d'une conversation. */
  getConversationUserIds(conversationId: string): Set<string> {
    return new Set(this.conversationClients.get(conversationId)?.values() ?? []);
  }

  /** Abonne un client au flux d'un groupe de chat (tournoi/event, temps réel). */
  addGroupChatClient(groupChatId: string, userId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.groupChatClients.has(groupChatId)) this.groupChatClients.set(groupChatId, new Map());
    this.groupChatClients.get(groupChatId)!.set(res, userId);
    this.marquerPresence('groupChat', groupChatId, userId);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.groupChatClients.get(groupChatId)?.delete(res);
      if (this.groupChatClients.get(groupChatId)?.size === 0) this.groupChatClients.delete(groupChatId);
      this.retirerPresence('groupChat', groupChatId, userId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected', groupChatId })}\n\n`);
  }

  /** Diffuse un évènement à tous les clients du fil d'un groupe de chat (best-effort). */
  broadcastGroupChatLocal(groupChatId: string, event: unknown): void {
    const clients = this.groupChatClients.get(groupChatId);
    if (!clients?.size) return;
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const dead: Response[] = [];
    clients.forEach((_userId, res) => { try { res.write(payload); } catch { dead.push(res); } });
    dead.forEach((res) => clients.delete(res));
  }

  /** Ensemble des userId actuellement connectés au fil d'un groupe de chat. */
  getGroupChatUserIds(groupChatId: string): Set<string> {
    return new Set(this.groupChatClients.get(groupChatId)?.values() ?? []);
  }

  // ------------------------------------------------------------------ Canal club
  // Disponibilités d'un club en direct (grille Réserver) : clubId -> Set<Response>.
  // Émission jumelle des événements de créneau par terrain — le client de la page
  // Réserver ouvre UNE connexion par onglet au lieu d'une par terrain.
  private clubClients: Map<string, Set<Response>> = new Map();

  /** Abonne un client au flux des disponibilités d'un club (page Réserver). */
  addClubClient(clubId: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const keepAlive = setInterval(() => {
      // Garde : un write sur socket morte peut jeter en synchrone → sans ce try/catch,
      // l'exception non capturée ferait sortir le process (cf. handler uncaughtException).
      try { res.write(': ping\n\n'); } catch { /* socket morte : le handler 'close' nettoiera */ }
    }, 30_000);

    if (!this.clubClients.has(clubId)) this.clubClients.set(clubId, new Set());
    this.clubClients.get(clubId)!.add(res);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.clubClients.get(clubId)?.delete(res);
      if (this.clubClients.get(clubId)?.size === 0) this.clubClients.delete(clubId);
    });

    res.write(`data: ${JSON.stringify({ type: 'connected', clubId })}\n\n`);
  }

  /** Diffuse un événement de créneau à tous les clients Réserver d'un club (best-effort). */
  broadcastClubLocal(clubId: string, event: SSEEvent): void {
    const clients = this.clubClients.get(clubId);
    if (!clients?.size) return;
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const dead: Response[] = [];
    clients.forEach((res) => { try { res.write(payload); } catch { dead.push(res); } });
    dead.forEach((res) => clients.delete(res));
  }

  // ─── Émission publique : local d'abord, puis les autres instances ────────────────────
  //
  // Un client SSE est attaché au process qui a accepté sa connexion : lui seul peut lui
  // écrire. Le jour où le backend tourne en plusieurs workers, une réservation confirmée sur
  // le worker A n'atteindrait jamais la grille ouverte sur le worker B. D'où la publication.
  //
  // L'ordre compte : on sert SES clients avant de parler au réseau, et un Redis muet ne
  // dégrade donc rien de ce qui marche aujourd'hui.

  broadcast(resourceId: string, event: SSEEvent): void {
    this.broadcastLocal(resourceId, event);
    publishBus(SSE_BUS, { kind: 'resource', id: resourceId, event });
  }

  notifyUser(userId: string, data: unknown): void {
    this.notifyUserLocal(userId, data);
    publishBus(SSE_BUS, { kind: 'user', id: userId, event: data });
  }

  broadcastMatch(reservationId: string, event: unknown): void {
    this.broadcastMatchLocal(reservationId, event);
    publishBus(SSE_BUS, { kind: 'match', id: reservationId, event });
  }

  broadcastConversation(conversationId: string, event: unknown): void {
    this.broadcastConversationLocal(conversationId, event);
    publishBus(SSE_BUS, { kind: 'conversation', id: conversationId, event });
  }

  broadcastGroupChat(groupChatId: string, event: unknown): void {
    this.broadcastGroupChatLocal(groupChatId, event);
    publishBus(SSE_BUS, { kind: 'groupChat', id: groupChatId, event });
  }

  broadcastClub(clubId: string, event: SSEEvent): void {
    this.broadcastClubLocal(clubId, event);
    publishBus(SSE_BUS, { kind: 'club', id: clubId, event });
  }

  // ─── Présence partagée ───────────────────────────────────────────────────────────────
  //
  // « Cette personne lit-elle déjà le fil ? » sert à NE PAS lui envoyer d'email. La réponse
  // ne peut pas venir du seul process : avec deux workers, chacun ne voit que ses lecteurs et
  // écrirait à quelqu'un qui a la conversation ouverte ailleurs. Le registre vit donc dans
  // Redis, en plus des Maps locales — best-effort : si Redis se tait, on retombe exactement
  // sur le comportement mono-instance d'aujourd'hui.

  private cleF(kind: PresenceKind, id: string): string { return `presence:${kind}:${id}`; }

  private marquerPresence(kind: PresenceKind, id: string, userId: string): void {
    void Promise.resolve(redis.sadd(this.cleF(kind, id), userId)).catch(() => {});
    // Filet : si un process meurt sans fermer ses flux, la clé disparaît d'elle-même.
    void Promise.resolve(redis.expire(this.cleF(kind, id), PRESENCE_TTL_SEC)).catch(() => {});
  }

  private retirerPresence(kind: PresenceKind, id: string, userId: string): void {
    // Seulement si plus aucun flux local de cette personne sur ce canal (deux onglets).
    if (this.lecteursLocaux(kind, id).has(userId)) return;
    void Promise.resolve(redis.srem(this.cleF(kind, id), userId)).catch(() => {});
  }

  private lecteursLocaux(kind: PresenceKind, id: string): Set<string> {
    const map = kind === 'match' ? this.matchClients
      : kind === 'conversation' ? this.conversationClients
      : this.groupChatClients;
    return new Set(map.get(id)?.values() ?? []);
  }

  /** Qui lit ce fil en direct, toutes instances confondues. */
  async watchingUserIds(kind: PresenceKind, id: string): Promise<Set<string>> {
    const locaux = this.lecteursLocaux(kind, id);
    try {
      for (const u of await redis.smembers(this.cleF(kind, id))) locaux.add(u);
    } catch { /* Redis muet : les lecteurs locaux valent mieux que rien */ }
    return locaux;
  }

  /** Rejoue chez nous ce qu'une autre instance a émis — jamais republié (sinon ping-pong). */
  applyFromBus(payload: unknown): void {
    const p = payload as { kind?: string; id?: string; event?: unknown } | null;
    if (!p?.kind || !p.id) return;
    switch (p.kind) {
      case 'resource': return this.broadcastLocal(p.id, p.event as SSEEvent);
      case 'user': return this.notifyUserLocal(p.id, p.event);
      case 'match': return this.broadcastMatchLocal(p.id, p.event);
      case 'conversation': return this.broadcastConversationLocal(p.id, p.event);
      case 'groupChat': return this.broadcastGroupChatLocal(p.id, p.event);
      case 'club': return this.broadcastClubLocal(p.id, p.event as SSEEvent);
    }
  }
}

const SSE_BUS = 'sse';
onBus(SSE_BUS, (payload) => SSEService.getInstance().applyFromBus(payload));
