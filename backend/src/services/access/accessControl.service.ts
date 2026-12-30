import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { hasSecretKey, open, seal } from '../../utils/secretBox';
import { reportError } from '../../observability/reportError';
import { notifyAccessCode } from '../../email/notifications/access';
import { NeopProvider } from './neopProvider';
import { ACCESS_MODES, AccessArea, AccessMode, AccessProvider, AccessWindow, GrantStatus } from './types';

/**
 * Code de porte : garde la serrure du club d'accord avec ses réservations.
 *
 * Un seul geste, `sync(reservationId)` : il regarde ce que la réservation DEVRAIT avoir (rien, ou
 * telle porte de telle à telle heure), ce qu'elle a, et comble l'écart. Confirmer, déplacer,
 * annuler et reprendre après une panne passent tous par lui — un chemin oublié (série, cours,
 * terrain bloqué) est rattrapé par `sweep()`, chaque minute.
 *
 * ⚠️ Jamais bloquant : une serrure en panne ne doit empêcher ni de réserver ni d'annuler.
 * ⚠️ Un code ne sort QUE par `viewsFor`, `notifyAccessCode` et `codeForReminder` (joueurs de la
 *    réservation) : jamais dans un journal, une erreur, une liste publique ou une notification.
 */
const BEFORE_MS = 15 * 60_000;
const AFTER_MS = 10 * 60_000;
/** La doc demande au moins 5 s entre la création et la lecture du code. */
const CODE_DELAY_MS = 6_000;
/** Plus long que le pire enchaînement d'appels (chacun est coupé à 15 s). */
const LOCK_MS = 3 * 60_000;
const MAX_FAST_ATTEMPTS = 5;
/** Au-delà, le club est prévenu à l'écran mais on réessaie quand même, plus lentement. */
const SLOW_RETRY_MS = 30 * 60_000;
const SWEEP_BUDGET_MS = 35_000;

export const accessControlEnabled = () => process.env.ACCESS_CONTROL_ENABLED === 'true' && hasSecretKey();

export const accessWindow = (r: { startTime: Date; endTime: Date }): AccessWindow =>
  ({ from: new Date(r.startTime.getTime() - BEFORE_MS), to: new Date(r.endTime.getTime() + AFTER_MS) });

const CONFIG_SELECT = {
  mode: true, neopLogin: true, neopPasswordSealed: true, staticCodeSealed: true, defaultAreaId: true, courtAreas: true,
} satisfies Prisma.ClubAccessConfigSelect;
type Config = Prisma.ClubAccessConfigGetPayload<{ select: typeof CONFIG_SELECT }>;

const RESA_SELECT = {
  id: true, status: true, type: true, startTime: true, endTime: true, resourceId: true,
  resource: { select: { name: true, clubId: true, club: { select: { accessConfig: { select: CONFIG_SELECT } } } } },
  accessGrant: true,
} satisfies Prisma.ReservationSelect;
type Resa = Prisma.ReservationGetPayload<{ select: typeof RESA_SELECT }>;

interface Wanted { areaId: string; window: AccessWindow }

function areaFor(config: Config, resourceId: string): string | null {
  const own = (config.courtAreas as Record<string, unknown> | null)?.[resourceId];
  return typeof own === 'string' && own ? own : config.defaultAreaId;
}

function wantedFor(r: Resa, now: Date): Wanted | null {
  const config = r.resource.club.accessConfig;
  if (config?.mode !== 'NEOP' || r.status !== 'CONFIRMED' || r.type !== 'COURT') return null;
  const window = accessWindow(r);
  const areaId = areaFor(config, r.resourceId);
  return areaId && window.to > now ? { areaId, window } : null;
}

const sameWindow = (g: { validFrom: Date | null; validTo: Date | null }, w: AccessWindow) =>
  g.validFrom?.getTime() === w.from.getTime() && g.validTo?.getTime() === w.to.getTime();

/** Reste-t-il un écart entre la réservation et la serrure ? */
function needsWork(r: Resa, now: Date): boolean {
  const g = r.accessGrant;
  const wanted = wantedFor(r, now);
  if (!g) return wanted !== null;
  if (!wanted) return g.status !== 'REVOKED' && (g.validTo ? g.validTo > now : true);
  return !g.externalId || !g.codeSealed || g.areaId !== wanted.areaId || !sameWindow(g, wanted.window);
}

export interface AccessView { status: 'READY' | 'PREPARING' | 'UNAVAILABLE'; code: string | null; /** null = code fixe, sans horaire. */ from: Date | null; to: Date | null }

export interface AccessSettingsInput {
  mode?: unknown; neopLogin?: unknown; neopPassword?: unknown; staticCode?: unknown; defaultAreaId?: unknown; courtAreas?: unknown;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export class AccessControlService {
  /** Remplacé dans les tests. */
  constructor(private readonly schedule: (fn: () => void, ms: number) => void = (fn, ms) => { setTimeout(fn, ms).unref(); }) {}

  private provider(config: Pick<Config, 'neopLogin' | 'neopPasswordSealed'> | null): AccessProvider {
    if (!config?.neopLogin || !config.neopPasswordSealed) throw new Error('ACCESS_CREDENTIALS_REQUIRED');
    return new NeopProvider(config.neopLogin, open(config.neopPasswordSealed));
  }

  /** À appeler après une confirmation, un déplacement ou une annulation. Ne lève jamais, n'attend rien. */
  changed(reservationId: string, opts: { confirmed?: boolean; silent?: boolean } = {}): void {
    if (!accessControlEnabled()) return;
    void (async () => {
      if (opts.confirmed && !opts.silent) await this.sendStaticCode(reservationId);
      await this.sync(reservationId, opts.silent);
    })().catch((err) => reportError(err, { source: 'access:changed' }));
  }

  /** Code fixe du club : rien à poser sur une serrure, il suffit de le donner. */
  private async sendStaticCode(reservationId: string): Promise<void> {
    const r = await prisma.reservation.findUnique({ where: { id: reservationId }, select: RESA_SELECT });
    const config = r?.resource.club.accessConfig;
    if (!r || config?.mode !== 'STATIC' || !config.staticCodeSealed || r.type !== 'COURT' || r.status !== 'CONFIRMED') return;
    if (r.endTime <= new Date()) return;
    await notifyAccessCode(r.id, open(config.staticCodeSealed), null);
  }

  async sync(reservationId: string, silent = false): Promise<void> {
    if (!accessControlEnabled()) return;
    const now = new Date();
    const first = await prisma.reservation.findUnique({ where: { id: reservationId }, select: RESA_SELECT });
    if (!first || !needsWork(first, now)) return;

    const lockedUntil = new Date(now.getTime() + LOCK_MS);
    if (!first.accessGrant) {
      try {
        await prisma.accessGrant.create({ data: { reservationId, clubId: first.resource.clubId, lockedUntil, silent } });
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002') return; // un autre traitement vient de le prendre
        throw err;
      }
    } else {
      const claim = await prisma.accessGrant.updateMany({
        where: { id: first.accessGrant.id, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        data: { lockedUntil },
      });
      if (claim.count === 0) return;
    }

    // Relue SOUS le verrou : ce qui précède a pu changer entre-temps.
    const r = await prisma.reservation.findUnique({ where: { id: reservationId }, select: RESA_SELECT });
    if (!r?.accessGrant) return;
    const grantId = r.accessGrant.id;
    try {
      await this.settle(r, r.accessGrant, now);
    } catch (err) {
      await this.recordFailure(r, now, err);
    } finally {
      await prisma.accessGrant.updateMany({ where: { id: grantId }, data: { lockedUntil: null } });
    }
  }

  private async settle(r: Resa, grant: NonNullable<Resa['accessGrant']>, now: Date): Promise<void> {
    const wanted = wantedFor(r, now);
    const save = (data: Prisma.AccessGrantUpdateInput) => prisma.accessGrant.update({ where: { id: grant.id }, data });
    let { externalId } = grant;
    const provider = () => this.provider(r.resource.club.accessConfig);

    // Annulée, ou déplacée vers une autre porte : l'ancien accès doit disparaître D'ABORD.
    if (externalId && grant.areaId && (!wanted || wanted.areaId !== grant.areaId)) {
      await provider().remove(grant.areaId, externalId);
      externalId = null;
      await save({ externalId: null, codeSealed: null });
    }
    if (!wanted) {
      await save({ status: 'REVOKED', codeSealed: null, attempts: 0, nextAttemptAt: null, lastError: null });
      return;
    }

    const waitForCode = async (id: string) => {
      await save({
        status: 'PENDING_CODE', externalId: id, areaId: wanted.areaId, codeSealed: null,
        validFrom: wanted.window.from, validTo: wanted.window.to,
        attempts: 0, lastError: null, nextAttemptAt: new Date(Date.now() + CODE_DELAY_MS),
      });
      this.schedule(() => { this.sync(r.id).catch((err) => reportError(err, { source: 'access:code' })); }, CODE_DELAY_MS + 500);
    };

    if (externalId && !sameWindow(grant, wanted.window)) {
      try {
        await provider().update(wanted.areaId, externalId, wanted.window);
        return await waitForCode(externalId);
      } catch (err) {
        if ((err as Error).message !== 'ACCESS_NOT_FOUND') throw err;
        externalId = null; // supprimé à la main côté serrure : on en repose un
        await save({ externalId: null, codeSealed: null });
      }
    }
    if (!externalId) {
      // Nom neutre : ni joueur ni email chez le fournisseur.
      return await waitForCode(await provider().create(wanted.areaId, `Palova ${r.id}`, wanted.window));
    }

    // Trop tôt pour demander le code (un second appel direct arrive dans les 6 s).
    if (grant.attempts === 0 && grant.nextAttemptAt && grant.nextAttemptAt > now) return;
    const code = await provider().code(wanted.areaId, externalId);
    if (!code) throw new Error('ACCESS_CODE_NOT_READY');
    await save({ status: 'ACTIVE', codeSealed: seal(code), attempts: 0, nextAttemptAt: null, lastError: null });
    if (grant.silent) return;
    try { await notifyAccessCode(r.id, code, wanted.window); }
    catch (err) { reportError(err, { source: 'access:mail' }); }
  }

  private async recordFailure(r: Resa, now: Date, err: unknown): Promise<void> {
    const grant = r.accessGrant!;
    const message = (err as Error)?.message ?? '';
    const lastError = /^ACCESS_[A-Z_]+$/.test(message) ? message : 'ACCESS_INTERNAL';
    if (lastError === 'ACCESS_INTERNAL') reportError(err, { source: 'access:sync' });
    const attempts = grant.attempts + 1;
    const exhausted = attempts >= MAX_FAST_ATTEMPTS;
    const status: GrantStatus = !exhausted ? (grant.status as GrantStatus) : wantedFor(r, now) ? 'FAILED' : 'REVOKE_FAILED';
    const delay = exhausted ? SLOW_RETRY_MS : 2 ** (attempts - 1) * 60_000;
    await prisma.accessGrant.update({
      where: { id: grant.id },
      data: { attempts, status, lastError, nextAttemptAt: new Date(now.getTime() + delay) },
    });
  }

  /** Reprise de chaque minute : tout ce qui manque encore, le plus proche dans le temps d'abord. */
  async sweep(): Promise<number> {
    if (!accessControlEnabled()) return 0;
    const now = new Date();
    const rows = await prisma.reservation.findMany({
      where: {
        endTime: { gt: new Date(now.getTime() - AFTER_MS) },
        OR: [
          { status: 'CONFIRMED', type: 'COURT', resource: { club: { accessConfig: { is: { mode: 'NEOP' } } } } },
          { accessGrant: { is: { status: { not: 'REVOKED' } } } },
        ],
      },
      select: RESA_SELECT, orderBy: { startTime: 'asc' },
    });
    let done = 0;
    for (const r of rows) {
      if (Date.now() - now.getTime() > SWEEP_BUDGET_MS) break;
      if (!needsWork(r, now)) continue;
      if (r.accessGrant?.nextAttemptAt && r.accessGrant.nextAttemptAt > now) continue;
      try { await this.sync(r.id); done++; }
      catch (err) { reportError(err, { source: 'access:sweep' }); }
    }
    return done;
  }

  // --- Côté joueur ---

  /**
   * Le code des réservations dont `viewerId` est joueur ou titulaire. ⚠️ Le droit est vérifié ICI,
   * pas chez l'appelant : une réservation dont il n'est pas ne ressort pas du tout. Une place
   * tenue mais pas encore payée (DUE) n'ouvre pas la porte non plus.
   */
  async viewsFor(reservationIds: string[], viewerId: string | null): Promise<Record<string, AccessView>> {
    if (!accessControlEnabled() || !viewerId || reservationIds.length === 0) return {};
    const rows = await prisma.reservation.findMany({
      where: {
        id: { in: reservationIds }, status: 'CONFIRMED', type: 'COURT',
        endTime: { gt: new Date(Date.now() - AFTER_MS) },
        OR: [{ userId: viewerId }, { participants: { some: { userId: viewerId, paymentStatus: { not: 'DUE' } } } }],
      },
      select: RESA_SELECT,
    });
    return Object.fromEntries(rows.flatMap((r) => {
      try {
        const view = this.viewOf(r);
        return view ? [[r.id, view]] : [];
      } catch (err) {
        reportError(err, { source: 'access:view' });
        return [];
      }
    }));
  }

  private viewOf(r: Resa): AccessView | null {
    const config = r.resource.club.accessConfig;
    const { from, to } = accessWindow(r);
    if (config?.mode === 'STATIC') {
      return config.staticCodeSealed ? { status: 'READY', code: open(config.staticCodeSealed), from: null, to: null } : null;
    }
    const wanted = wantedFor(r, new Date());
    if (!wanted) return null;
    const g = r.accessGrant;
    // Un code posé pour un ancien horaire ou une autre porte n'ouvrirait rien : on ne le montre pas.
    if (g?.status === 'ACTIVE' && g.codeSealed && g.areaId === wanted.areaId && sameWindow(g, wanted.window)) {
      return { status: 'READY', code: open(g.codeSealed), from, to };
    }
    return { status: g?.status === 'FAILED' ? 'UNAVAILABLE' : 'PREPARING', code: null, from, to };
  }

  /** Pour les rappels : le code de cette réservation, ou null. L'appelant n'écrit qu'aux joueurs. */
  async codeForReminder(reservationId: string, playerId: string): Promise<string | null> {
    return (await this.viewsFor([reservationId], playerId))[reservationId]?.code ?? null;
  }

  // --- Côté gérant ---

  /** ⚠️ Ni mot de passe ni code fixe : l'écran sait seulement s'ils existent. */
  async getSettings(clubId: string) {
    if (!accessControlEnabled()) throw new Error('ACCESS_DISABLED');
    const [config, courts, failures] = await Promise.all([
      prisma.clubAccessConfig.findUnique({ where: { clubId }, select: CONFIG_SELECT }),
      prisma.resource.findMany({ where: { clubId, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.accessGrant.findMany({
        where: { clubId, attempts: { gt: 0 }, reservation: { endTime: { gt: new Date() } } },
        select: {
          reservationId: true, status: true, attempts: true, lastError: true, nextAttemptAt: true,
          reservation: { select: { startTime: true, status: true, resource: { select: { name: true } } } },
        },
        orderBy: { reservation: { startTime: 'asc' } }, take: 20,
      }),
    ]);
    return {
      mode: (config?.mode ?? 'NONE') as AccessMode,
      neopLogin: config?.neopLogin ?? '',
      hasNeopPassword: !!config?.neopPasswordSealed,
      hasStaticCode: !!config?.staticCodeSealed,
      defaultAreaId: config?.defaultAreaId ?? null,
      courtAreas: (config?.courtAreas ?? {}) as Record<string, string>,
      courts,
      failures: failures.map((f) => ({
        reservationId: f.reservationId, status: f.status, attempts: f.attempts, lastError: f.lastError,
        nextAttemptAt: f.nextAttemptAt, startTime: f.reservation.startTime,
        cancelled: f.reservation.status === 'CANCELLED', courtName: f.reservation.resource.name,
      })),
    };
  }

  /** Champ absent = inchangé. Un mot de passe vide ne l'efface pas : l'écran ne le connaît pas. */
  async saveSettings(clubId: string, input: AccessSettingsInput) {
    if (!accessControlEnabled()) throw new Error('ACCESS_DISABLED');
    const current = await prisma.clubAccessConfig.findUnique({ where: { clubId }, select: CONFIG_SELECT });
    const next = {
      mode: current?.mode ?? 'NONE', neopLogin: current?.neopLogin ?? null, neopPasswordSealed: current?.neopPasswordSealed ?? null,
      staticCodeSealed: current?.staticCodeSealed ?? null, defaultAreaId: current?.defaultAreaId ?? null,
      courtAreas: (current?.courtAreas ?? {}) as Record<string, string>,
    };
    if (input.mode !== undefined) {
      if (!(ACCESS_MODES as readonly unknown[]).includes(input.mode)) throw new Error('VALIDATION_ERROR');
      next.mode = input.mode as string;
    }
    if (text(input.neopLogin)) next.neopLogin = text(input.neopLogin).slice(0, 200);
    // Le mot de passe n'est pas rogné : une espace peut en faire partie.
    if (typeof input.neopPassword === 'string' && input.neopPassword) next.neopPasswordSealed = seal(input.neopPassword.slice(0, 200));
    if (text(input.staticCode)) {
      if (!/^[0-9A-Za-z*#]{3,12}$/.test(text(input.staticCode))) throw new Error('ACCESS_STATIC_CODE_INVALID');
      next.staticCodeSealed = seal(text(input.staticCode));
    }
    if (input.defaultAreaId !== undefined) next.defaultAreaId = text(input.defaultAreaId).slice(0, 100) || null;
    if (input.courtAreas !== undefined) {
      if (!input.courtAreas || typeof input.courtAreas !== 'object' || Array.isArray(input.courtAreas)) throw new Error('VALIDATION_ERROR');
      const own = await prisma.resource.findMany({ where: { clubId }, select: { id: true } });
      const areas = input.courtAreas as Record<string, unknown>;
      next.courtAreas = Object.fromEntries(own.flatMap(({ id }) => (text(areas[id]) ? [[id, text(areas[id]).slice(0, 100)]] : [])));
    }
    if (next.mode === 'STATIC' && !next.staticCodeSealed) throw new Error('ACCESS_STATIC_CODE_INVALID');
    if (next.mode === 'NEOP') {
      if (!next.neopLogin || !next.neopPasswordSealed) throw new Error('ACCESS_CREDENTIALS_REQUIRED');
      if (!next.defaultAreaId && Object.keys(next.courtAreas).length === 0) throw new Error('ACCESS_AREA_REQUIRED');
    }
    await prisma.clubAccessConfig.upsert({ where: { clubId }, create: { clubId, ...next }, update: next });
    return this.getSettings(clubId);
  }

  private async clubProvider(clubId: string): Promise<AccessProvider> {
    if (!accessControlEnabled()) throw new Error('ACCESS_DISABLED');
    return this.provider(await prisma.clubAccessConfig.findUnique({ where: { clubId }, select: CONFIG_SELECT }));
  }

  /** Avec des identifiants fournis : les vérifie AVANT de les enregistrer. */
  async listAreas(clubId: string, candidate?: { neopLogin?: unknown; neopPassword?: unknown }): Promise<AccessArea[]> {
    if (text(candidate?.neopLogin) && typeof candidate?.neopPassword === 'string' && candidate.neopPassword) {
      if (!accessControlEnabled()) throw new Error('ACCESS_DISABLED');
      return new NeopProvider(text(candidate.neopLogin), candidate.neopPassword).listAreas();
    }
    return (await this.clubProvider(clubId)).listAreas();
  }

  /** Pose un vrai accès de 10 minutes et rend son code, à taper sur le clavier. Il expire seul. */
  async testDoor(clubId: string, areaId: unknown, delayMs = CODE_DELAY_MS): Promise<{ code: string; until: Date }> {
    if (!text(areaId)) throw new Error('ACCESS_AREA_REQUIRED');
    const provider = await this.clubProvider(clubId);
    const window = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 10 * 60_000) };
    const id = await provider.create(text(areaId), 'Palova essai', window);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const code = await provider.code(text(areaId), id);
    if (!code) throw new Error('ACCESS_CODE_NOT_READY');
    return { code, until: window.to };
  }

  async retry(clubId: string, reservationId: string) {
    if (!accessControlEnabled()) throw new Error('ACCESS_DISABLED');
    const grant = await prisma.accessGrant.findFirst({ where: { reservationId, clubId }, select: { id: true } });
    if (!grant) throw new Error('RESERVATION_NOT_FOUND');
    await this.sync(reservationId);
    return this.getSettings(clubId);
  }
}

export const accessControl = new AccessControlService();
