import type { Request, Response } from 'express';
import { prisma } from '../db/prisma';
import { DEMO_EMAIL_DOMAIN } from '../services/prospectDemo/markers';

/**
 * Visite de l'espace gérant de la démo publique : une session du compte gérant FICTIF, en
 * lecture seule (claim `demoView` du jeton, cf. `signDemoViewToken`).
 *
 * ⚠️ Appliqué dans `middleware/auth.ts`, le seul endroit où un jeton devient une identité : une
 * route ajoutée demain est donc couverte sans y penser. Jamais route par route.
 * ⚠️ `code` est stable (le site s'en sert), `error` est une phrase : plusieurs écrans affichent
 * `error` tel quel.
 */
export const DEMO_READ_ONLY = {
  error: 'Vous visitez la démo en lecture seule : rien n’est enregistré.',
  code: 'DEMO_READ_ONLY',
} as const;

/** Lectures refusées malgré tout : fichiers à télécharger et portes vers Stripe. */
const DENIED_READS = /\/(export|invoices|login-link)(\/|$)/;

interface RealPerson { id: string; email: string; phone: string | null; firstName: string; lastName: string }

const MASK = 'masqué';
const MASKED_FIRST = 'Visiteur';
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const EMAIL_OK = new RegExp(`@(${DEMO_EMAIL_DOMAIN.replace(/\./g, '\\.')}|palova\\.fr)$`, 'i');
const ID_KEYS = ['id', 'userId', 'playerId', 'memberId', 'authorId', 'senderId', 'organizerId', 'reporterId'];
const NAME_KEYS = ['name', 'fullName', 'displayName', 'userName', 'memberName', 'playerName', 'clientName', 'customerName', 'authorName', 'senderName'];
const PRIVATE_KEYS = ['avatarUrl', 'birthDate', 'address', 'postalCode', 'city', 'licenseNumber'];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Les comptes qui ne sont PAS du décor : un vrai joueur inscrit sur la démo, un vrai compte d'équipe. */
async function realPeopleOf(clubId: string): Promise<RealPerson[]> {
  return prisma.user.findMany({
    where: {
      NOT: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } },
      OR: [
        { clubMemberships: { some: { clubId } } },
        { staffRoles: { some: { clubId } } },
        { reservations: { some: { resource: { clubId } } } },
        { reservationParticipations: { some: { reservation: { resource: { clubId } } } } },
      ],
    },
    select: { id: true, email: true, phone: true, firstName: true, lastName: true },
  });
}

/**
 * Rend une copie de `body` sans rien qui identifie une vraie personne : ses noms et coordonnées
 * là où son compte est cité, son nom complet et son téléphone dans les textes, et toute adresse
 * email hors du décor. Pur, pour être testable.
 */
export function maskRealPeople(body: unknown, people: RealPerson[]): unknown {
  const ids = new Set(people.map((p) => p.id));
  const pairs = new Set(people.map((p) => `${p.firstName}\u0000${p.lastName}`.toLowerCase()));
  const needles = people.flatMap((p) => [
    `${p.firstName} ${p.lastName}`, `${p.lastName} ${p.firstName}`, `${p.firstName} ${p.lastName.charAt(0)}.`, p.phone ?? '',
  ]).map((s) => s.trim()).filter((s) => s.length >= 4);
  const inText = needles.length ? new RegExp(needles.map(escapeRe).join('|'), 'gi') : null;

  const text = (s: string) => {
    const out = s.replace(EMAIL, (m) => (EMAIL_OK.test(m) ? m : MASK));
    return inText ? out.replace(inText, MASKED_FIRST) : out;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return text(v);
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const src = v as Record<string, unknown>;
    const pair = typeof src.firstName === 'string' && typeof src.lastName === 'string'
      && pairs.has(`${src.firstName}\u0000${src.lastName}`.toLowerCase());
    const real = pair || ID_KEYS.some((k) => typeof src[k] === 'string' && ids.has(src[k] as string));
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(src)) {
      if (real && typeof val === 'string') {
        if (k === 'firstName') { out[k] = MASKED_FIRST; continue; }
        if (k === 'lastName' || k === 'email' || k === 'phone') { out[k] = MASK; continue; }
        if (NAME_KEYS.includes(k)) { out[k] = MASKED_FIRST; continue; }
        if (PRIVATE_KEYS.includes(k)) { out[k] = null; continue; }
      }
      out[k] = walk(val);
    }
    return out;
  };
  // Aller-retour JSON d'abord : Date et Decimal n'ont leur forme finale qu'après `toJSON`.
  return body === undefined ? body : walk(JSON.parse(JSON.stringify(body)));
}

/**
 * Applique la visite à cette requête. Rend `false` quand la réponse est déjà partie (refus).
 * ⚠️ Refus par défaut : seules les lectures JSON passent. Un fichier — export, facture, image de
 * conversation — ne peut pas être masqué, donc il ne sort pas.
 */
export async function enterDemoView(req: Request, res: Response, clubId: string): Promise<boolean> {
  const deny = () => { res.status(403).json(DEMO_READ_ONLY); };
  const path = req.originalUrl.split('?')[0];
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) || DENIED_READS.test(path)) { deny(); return false; }

  const people = await realPeopleOf(clubId);
  const json = res.json.bind(res);
  const send = res.send.bind(res);
  res.json = ((body: unknown) => json(maskRealPeople(body, people))) as Response['json'];
  res.send = ((body: unknown) => {
    const type = String(res.getHeader('Content-Type') ?? '');
    if (res.getHeader('Content-Disposition') || (body != null && body !== '' && !type.includes('json'))) {
      res.removeHeader('Content-Disposition');
      res.status(403).type('json');
      return send(JSON.stringify(DEMO_READ_ONLY));
    }
    return send(body);
  }) as Response['send'];
  res.sendFile = (() => { deny(); }) as Response['sendFile'];
  return true;
}
