import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { signImpersonationToken } from '../../utils/token';

const REDACT_KEY_FRAGMENTS = ['password', 'token', 'secret'];

function sanitizeBody(body: unknown): unknown {
  if (!body || typeof body !== 'object') return body;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    out[key] = REDACT_KEY_FRAGMENTS.some((f) => key.toLowerCase().includes(f)) ? '[retiré]' : value;
  }
  return out;
}

export type ImpersonationTargetRole = 'OWNER' | 'ADMIN' | 'STAFF' | 'PLAYER';

export interface ImpersonationTarget {
  userId: string;
  name: string;
  email: string;
  role: ImpersonationTargetRole;
}

export interface StartImpersonationResult {
  token: string;
  session: { id: string; expiresAt: Date; targetName: string; clubSlug: string };
}

export class ImpersonationService {
  /** Membres d'UN club (staff + joueurs confondus), pour le sélecteur d'impersonation.
   *  Un membre qui est à la fois staff et joueur n'apparaît qu'une fois, sous son rôle staff.
   *  Comptes supprimés (RGPD) exclus : leurs lignes anonymisées sont inertes (cf. ClubService.listMembers). */
  async searchTargets(clubId: string, query: string): Promise<ImpersonationTarget[]> {
    const [staff, players] = await Promise.all([
      prisma.clubMember.findMany({
        where: { clubId, user: { deletedAt: null } },
        orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        select: { userId: true, role: true, user: { select: { firstName: true, lastName: true, email: true, isSuperAdmin: true } } },
      }),
      prisma.clubMembership.findMany({
        where: { clubId, user: { deletedAt: null } },
        orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        select: { userId: true, user: { select: { firstName: true, lastName: true, email: true, isSuperAdmin: true } } },
      }),
    ]);

    const byUser = new Map<string, ImpersonationTarget>();
    for (const s of staff) {
      if (s.user.isSuperAdmin) continue;
      byUser.set(s.userId, {
        userId: s.userId, name: `${s.user.firstName} ${s.user.lastName}`, email: s.user.email,
        role: s.role as ImpersonationTargetRole,
      });
    }
    for (const p of players) {
      if (p.user.isSuperAdmin || byUser.has(p.userId)) continue;
      byUser.set(p.userId, {
        userId: p.userId, name: `${p.user.firstName} ${p.user.lastName}`, email: p.user.email, role: 'PLAYER',
      });
    }

    const q = query.trim().toLowerCase();
    const all = Array.from(byUser.values());
    const filtered = q
      ? all.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      : all;
    return filtered.slice(0, 20);
  }

  /** Démarre une session d'emprunt d'identité — réservé au super-admin appelant (garde à la
   *  route). `now` est un paramètre explicite (pas `new Date()` interne) pour rester testable
   *  déterministe, comme le reste du repo (cf. evaluateClub dans platformBilling.service.ts). */
  async start(
    superAdminId: string, clubId: string, targetUserId: string, reason: string | undefined, now: Date,
  ): Promise<StartImpersonationResult> {
    // `deletedAt: null` : un compte supprimé (anonymisé, jamais cascade-delete — cf.
    // account.service.ts) ne doit pas rester sélectionnable ; findUnique renvoie alors
    // null et TARGET_NOT_MEMBER couvre le cas gratuitement. Un seul findUnique (pas un
    // deuxième plus loin pour le jeton) : mêmes champs suffisent aux deux usages.
    const target = await prisma.user.findUnique({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, email: true, firstName: true, lastName: true, isSuperAdmin: true, tokenVersion: true },
    });
    if (!target) throw new Error('TARGET_NOT_MEMBER');
    if (target.isSuperAdmin) throw new Error('CANNOT_IMPERSONATE_SUPERADMIN');

    const [member, membership] = await Promise.all([
      prisma.clubMember.findUnique({ where: { userId_clubId: { userId: targetUserId, clubId } } }),
      prisma.clubMembership.findUnique({ where: { userId_clubId: { userId: targetUserId, clubId } } }),
    ]);
    if (!member && !membership) throw new Error('TARGET_NOT_MEMBER');

    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true, slug: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');

    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
    const session = await prisma.impersonationSession.create({
      data: { superAdminId, targetUserId, clubId, reason: reason?.trim() || null, expiresAt },
    });

    const targetName = `${target.firstName} ${target.lastName}`;
    const token = signImpersonationToken(
      { id: target.id, email: target.email, tokenVersion: target.tokenVersion },
      { id: session.id, targetName, clubSlug: club.slug },
    );

    return { token, session: { id: session.id, expiresAt: session.expiresAt, targetName, clubSlug: club.slug } };
  }

  /** Session encore valable (ni terminée, ni expirée) — utilisé par authMiddleware à
   *  chaque requête d'un jeton d'emprunt. `now` explicite, même raison que dans `start`. */
  async isActive(sessionId: string, now: Date) {
    const session = await prisma.impersonationSession.findUnique({ where: { id: sessionId } });
    if (!session) return null;
    if (session.endedAt) return null;
    if (session.expiresAt <= now) return null;
    return session;
  }

  async getSession(sessionId: string) {
    return prisma.impersonationSession.findUnique({ where: { id: sessionId }, select: { id: true, superAdminId: true } });
  }

  /** Idempotent : `endedAt: null` dans le WHERE, un second appel ne fait rien. */
  async end(sessionId: string): Promise<void> {
    await prisma.impersonationSession.updateMany({
      where: { id: sessionId, endedAt: null },
      data: { endedAt: new Date() },
    });
  }

  async logAction(
    sessionId: string,
    entry: { method: string; path: string; statusCode: number; body?: unknown },
  ): Promise<void> {
    await prisma.impersonationAction.create({
      data: {
        sessionId, method: entry.method, path: entry.path, statusCode: entry.statusCode,
        bodySummary: sanitizeBody(entry.body) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}
