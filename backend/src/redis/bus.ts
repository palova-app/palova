import { randomUUID } from 'node:crypto';
import { redis } from './client';

/**
 * Bus temps réel entre instances du backend (Redis pub/sub).
 *
 * Tout ce qui vit **dans la mémoire d'un process** — les clients SSE connectés, le micro-cache
 * des disponibilités, le cache d'identité de l'auth — n'est connu que de ce process. Tant que
 * le backend est mono-instance, ça ne se voit pas. Dès qu'il y a deux workers, un joueur
 * connecté au worker A ne recevrait jamais l'événement émis par le worker B, et un token
 * révoqué sur A resterait valide 30 s sur B.
 *
 * Ce module est la couche qui manquait : les modules concernés publient ce qu'ils viennent de
 * faire, et rejouent localement ce que les autres ont fait.
 *
 * Deux principes non négociables :
 *
 * 1. **Best-effort, jamais bloquant.** Un Redis muet ne doit casser ni une écriture métier ni
 *    un envoi SSE : la publication échoue en silence, et chaque instance continue de servir
 *    ses propres clients comme avant (mêmes garanties qu'aujourd'hui, ni plus ni moins).
 * 2. **Diffusion locale d'abord, publication ensuite.** L'appelant n'attend jamais le réseau
 *    pour ses propres clients ; le bus ne sert qu'aux autres.
 */

/** Identité de ce process. Redis renvoie à l'émetteur ce qu'il publie : sans ce marqueur,
 *  l'instance qui diffuse rejouerait son propre événement à ses clients. */
export const INSTANCE_ID = randomUUID();

const PREFIXE = 'palova:';

type Handler = (payload: unknown) => void;
const handlers = new Map<string, Handler[]>();

// Éteint sous jest : les suites vérifient des effets locaux, un vrai abonnement Redis y
// ajouterait de l'asynchrone invisible. Les tests du bus le rallument explicitement.
let enabled = process.env.NODE_ENV !== 'test';
let subscriber: ReturnType<typeof redis.duplicate> | null = null;

export function _setBusEnabled(value: boolean): void { enabled = value; }
/** Rouvre la possibilité de s'abonner. Ne touche PAS aux handlers : ils sont déclarés à
 *  l'import des modules concernés, et rien ne les rejouerait entre deux tests. */
export function _resetBus(): void { subscriber = null; }
/** Réservé aux tests du bus lui-même. */
export function _clearBusHandlers(): void { handlers.clear(); }

/** Déclare ce qu'on veut recevoir des AUTRES instances. Sans effet réseau : `startBus` abonne. */
export function onBus(channel: string, handler: Handler): void {
  const list = handlers.get(channel) ?? [];
  list.push(handler);
  handlers.set(channel, list);
}

/** Annonce aux autres instances ce que celle-ci vient de faire. Ne lève jamais. */
export function publishBus(channel: string, payload: unknown): void {
  if (!enabled) return;
  try {
    const message = JSON.stringify({ from: INSTANCE_ID, payload });
    void Promise.resolve(redis.publish(PREFIXE + channel, message)).catch(() => {});
  } catch {
    // charge utile non sérialisable : le bus se tait, l'appelant continue
  }
}

/** Ouvre l'abonnement (un seul client dédié : en mode subscriber, ioredis interdit publish). */
export async function startBus(): Promise<void> {
  if (!enabled || subscriber || handlers.size === 0) return;
  // ⚠️ `duplicate()` hérite des options du client principal, dont `lazyConnect: true` et
  // `enableOfflineQueue: false` : le premier `subscribe` partait alors sur un socket pas
  // encore ouvert et mourait sur « Stream isn't writeable ». On les remplace ici — un client
  // d'abonnement n'a aucune raison d'être paresseux, et sa file d'attente ne contient que
  // des `subscribe`.
  subscriber = redis.duplicate({ lazyConnect: false, enableOfflineQueue: true });
  subscriber.on('error', () => { /* déjà journalisé par le client principal */ });
  subscriber.on('message', (canal: string, brut: string) => {
    let enveloppe: { from?: string; payload?: unknown };
    try { enveloppe = JSON.parse(brut); } catch { return; }
    if (!enveloppe || enveloppe.from === INSTANCE_ID) return; // le nôtre : déjà diffusé localement
    for (const h of handlers.get(canal.slice(PREFIXE.length)) ?? []) {
      try { h(enveloppe.payload); } catch { /* un handler fautif ne coupe pas le bus */ }
    }
  });
  // Le bus est un confort, pas une dépendance : s'il n'arrive pas à s'abonner, l'instance
  // doit démarrer quand même et continuer à servir SES propres clients — exactement comme
  // avant qu'il existe. Une exception ici tuerait le serveur au démarrage.
  try {
    await subscriber.subscribe(...[...handlers.keys()].map((c) => PREFIXE + c));
  } catch (e) {
    subscriber = null;
    throw new BusUnavailable((e as Error).message);
  }
}

/** Le bus n'a pas pu s'ouvrir. À journaliser, jamais à traiter comme un échec de démarrage. */
export class BusUnavailable extends Error {
  constructor(raison: string) { super(`bus indisponible : ${raison}`); this.name = 'BusUnavailable'; }
}
