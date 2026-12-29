import { advanceMatchWaitlist } from '../waitlist/waitlistAlerts';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { hmToMinutes, alertCoversStart } from './alertWindow';
import { playerCount } from '../../utils/courtType';
import { RatingService } from '../rating/rating.service';
import { inRange } from '../rating/range';
import { dispatch } from '../notification/dispatcher';
import { renderClubEmail, brandFromClub } from '../../email/registry';
import { emailTemplates } from '../club/emailTemplate.service';
import { clubAppUrl, formatDateRangeFr } from '../../email/links';
import { placesPhrase, levelRangeLabel, EMAIL_CLUB_SELECT } from '../../email/notifications';

export const MAX_ONE_OFF_ALERTS = 3;
export const MAX_RECURRING_ALERTS = 2;
export const MAX_WINDOW_DAYS = 7;
export const MAX_LEAD_DAYS = 30;
export const MAX_RECURRING_END_DAYS = 365;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 8;

export interface OneOffAlertInput {
  recurring?: false;
  date: string; from: string; to: string; // date=YYYY-MM-DD, from/to=HH:mm (heure du club)
  targetLevelMin?: number | null;         // fourchette optionnelle : les DEUX ou AUCUNE
  targetLevelMax?: number | null;
}
export interface RecurringAlertInput {
  recurring: true;
  daysOfWeek: number[]; // 1=lundi..7=dimanche (convention Luxon)
  from: string; to: string; // HH:mm, heure du club
  endsAt?: string | null;    // 'YYYY-MM-DD' optionnelle ; null/absente = sans fin
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
}
export type AlertInput = OneOffAlertInput | RecurringAlertInput;

interface AlertDTO {
  id: string; recurring: boolean;
  windowStart: string | null; windowEnd: string | null;
  daysOfWeek: number[]; fromHm: string | null; toHm: string | null; endsAt: string | null;
  targetLevelMin: number | null; targetLevelMax: number | null;
}

type AlertRow = {
  id: string; recurring: boolean;
  windowStart: Date | null; windowEnd: Date | null;
  daysOfWeek: number[]; fromHm: string | null; toHm: string | null; endsAt: Date | null;
  targetLevelMin: number | null; targetLevelMax: number | null;
};

const ALERT_SELECT = {
  id: true, recurring: true, windowStart: true, windowEnd: true,
  daysOfWeek: true, fromHm: true, toHm: true, endsAt: true,
  targetLevelMin: true, targetLevelMax: true,
} as const;

const toDTO = (a: AlertRow): AlertDTO => ({
  id: a.id, recurring: a.recurring,
  windowStart: a.windowStart ? a.windowStart.toISOString() : null,
  windowEnd: a.windowEnd ? a.windowEnd.toISOString() : null,
  daysOfWeek: a.daysOfWeek, fromHm: a.fromHm, toHm: a.toHm,
  endsAt: a.endsAt ? a.endsAt.toISOString() : null,
  targetLevelMin: a.targetLevelMin, targetLevelMax: a.targetLevelMax,
});

// Ré-export : le prédicat de fenêtre vit dans `alertWindow.ts`, partagé À L'IDENTIQUE avec les
// alertes de créneau depuis le 2026-08-09 (une partie est retenue si elle COMMENCE dans la
// fenêtre — cf. le commentaire du module pour pourquoi la contenance a été abandonnée).
export { alertCoversStart };

/** Valide une fourchette de niveau optionnelle : les deux bornes ou aucune, 1–8, min ≤ max. */
export function normalizeLevelRange(min: unknown, max: unknown): { min: number | null; max: number | null } {
  const empty = (v: unknown) => v == null;
  if (empty(min) && empty(max)) return { min: null, max: null };
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= LEVEL_MIN && v <= LEVEL_MAX;
  if (!ok(min) || !ok(max) || min > max) throw new Error('ALERT_LEVEL_INVALID');
  return { min, max };
}

/** Deux fourchettes se chevauchent-elles ? `a` est bornée ; `b` peut avoir des bornes null (non bornées). */
export function rangesOverlap(aMin: number, aMax: number, bMin: number | null, bMax: number | null): boolean {
  if (bMax != null && aMin > bMax) return false;
  if (bMin != null && aMax < bMin) return false;
  return true;
}

export class MatchAlertService {
  private ratingService = new RatingService();

  /** Résout un club ACTIVE + garantit l'adhésion (créée si absente, refus BLOCKED). */
  private async resolveClub(slug: string, userId: string): Promise<{ id: string; timezone: string; levelSystemEnabled: boolean }> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true, timezone: true, levelSystemEnabled: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const member = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } }, select: { status: true },
    });
    if (member?.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
    if (!member) await prisma.clubMembership.create({ data: { userId, clubId: club.id } });
    return { id: club.id, timezone: club.timezone, levelSystemEnabled: club.levelSystemEnabled };
  }

  async create(slug: string, userId: string, input: AlertInput): Promise<AlertDTO> {
    const club = await this.resolveClub(slug, userId);
    // La validation passe D'ABORD : une fourchette mal formée reste refusée même sur un club
    // sans classement (une désactivation ne doit pas transformer une erreur de saisie en
    // silence). Club sans classement → on IGNORE ensuite le critère plutôt que de rejeter :
    // l'alerte garde tout son sens, seul son filtre impossible tombe. Sans ça, `matchAndNotify`
    // traiterait l'alerte comme ouverte à tous tout en affichant une fourchette : filtre menteur.
    const asked = normalizeLevelRange(input.targetLevelMin, input.targetLevelMax);
    const level = club.levelSystemEnabled ? asked : { min: null, max: null };
    return input.recurring
      ? this.createRecurring(club, userId, input, level)
      : this.createOneOff(club, userId, input, level);
  }

  private async createOneOff(
    club: { id: string; timezone: string }, userId: string, input: OneOffAlertInput,
    level: { min: number | null; max: number | null },
  ): Promise<AlertDTO> {
    const start = DateTime.fromISO(`${input.date}T${input.from}`, { zone: club.timezone });
    const end   = DateTime.fromISO(`${input.date}T${input.to}`,   { zone: club.timezone });
    if (!start.isValid || !end.isValid || end <= start) throw new Error('ALERT_WINDOW_INVALID');

    const now = DateTime.now().setZone(club.timezone);
    if (end <= now) throw new Error('ALERT_WINDOW_INVALID');                       // fenêtre déjà passée
    if (end.diff(start, 'days').days > MAX_WINDOW_DAYS) throw new Error('ALERT_WINDOW_INVALID');
    if (start.diff(now, 'days').days > MAX_LEAD_DAYS) throw new Error('ALERT_WINDOW_INVALID');

    const active = await prisma.matchAlert.count({
      where: { userId, clubId: club.id, recurring: false, windowEnd: { gt: new Date() } },
    });
    if (active >= MAX_ONE_OFF_ALERTS) throw new Error('ALERT_LIMIT_REACHED');

    const created = await prisma.matchAlert.create({
      data: {
        userId, clubId: club.id, recurring: false,
        windowStart: start.toUTC().toJSDate(), windowEnd: end.toUTC().toJSDate(),
        targetLevelMin: level.min, targetLevelMax: level.max,
      },
      select: ALERT_SELECT,
    });
    return toDTO(created);
  }

  private async createRecurring(
    club: { id: string; timezone: string }, userId: string, input: RecurringAlertInput,
    level: { min: number | null; max: number | null },
  ): Promise<AlertDTO> {
    const days = [...new Set(input.daysOfWeek)].sort((a, b) => a - b);
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      throw new Error('ALERT_DAYS_INVALID');
    }
    const fromMin = hmToMinutes(input.from), toMin = hmToMinutes(input.to);
    if (fromMin == null || toMin == null || toMin <= fromMin) throw new Error('ALERT_WINDOW_INVALID');

    let endsAt: Date | null = null;
    if (input.endsAt) {
      const end = DateTime.fromISO(input.endsAt, { zone: club.timezone }).endOf('day');
      const now = DateTime.now().setZone(club.timezone);
      if (!end.isValid || end <= now || end.diff(now, 'days').days > MAX_RECURRING_END_DAYS) {
        throw new Error('ALERT_END_DATE_INVALID');
      }
      endsAt = end.toUTC().toJSDate();
    }

    const active = await prisma.matchAlert.count({
      where: { userId, clubId: club.id, recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    });
    if (active >= MAX_RECURRING_ALERTS) throw new Error('RECURRING_ALERT_LIMIT_REACHED');

    const created = await prisma.matchAlert.create({
      data: {
        userId, clubId: club.id, recurring: true,
        daysOfWeek: days, fromHm: input.from, toHm: input.to, endsAt,
        targetLevelMin: level.min, targetLevelMax: level.max,
      },
      select: ALERT_SELECT,
    });
    return toDTO(created);
  }

  async listMine(slug: string, userId: string): Promise<AlertDTO[]> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const now = new Date();
    const rows = await prisma.matchAlert.findMany({
      where: {
        clubId: club.id, userId,
        OR: [
          { recurring: false, windowEnd: { gt: now } },
          { recurring: true, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: ALERT_SELECT,
    });
    return rows.map(toDTO);
  }

  async remove(slug: string, userId: string, alertId: string): Promise<{ ok: true }> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    await prisma.matchAlert.deleteMany({ where: { id: alertId, userId, clubId: club.id } });
    return { ok: true };
  }

  /** Purge les alertes expirées (appelé par le job minute). Une récurrente à `endsAt: null`
   * n'est JAMAIS purgée ici (Prisma exclut naturellement les NULL d'un `lt`). */
  async purgeExpired(): Promise<number> {
    const now = new Date();
    const res = await prisma.matchAlert.deleteMany({
      where: {
        OR: [
          { recurring: false, windowEnd: { lt: now } },
          { recurring: true, endsAt: { lt: now } },
        ],
      },
    });
    return res.count;
  }

  /** Purge les hits dont la partie est terminée depuis >30 jours : une récurrente ne mourant
   * jamais, ses hits s'accumuleraient sans borne sans ce nettoyage (appelé par le job minute). */
  async purgeStaleHits(): Promise<number> {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const res = await prisma.matchAlertHit.deleteMany({ where: { reservation: { endTime: { lt: cutoff } } } });
    return res.count;
  }

  /**
   * Notifie les titulaires d'alertes actives dont la fenêtre CONTIENT cette partie
   * (padel, PUBLIC/CONFIRMED, à venir, ≥1 place). Niveau : fourchette contenant le
   * niveau connu, OU partie sans fourchette (ouverte à tous → tout le monde). Crée un
   * hit par (alerte, partie) pour ne jamais re-notifier. Renvoie les userId notifiés
   * (pour dédupliquer avec notifyOpenMatchProposed). Best-effort par destinataire.
   */
  async matchAndNotify(reservationId: string): Promise<string[]> {
    if (await advanceMatchWaitlist(reservationId)) return [];
    const resa = await prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true, status: true, visibility: true, startTime: true, endTime: true,
        targetLevelMin: true, targetLevelMax: true,
        resource: {
          select: {
            clubId: true, name: true, attributes: true,
            club: { select: EMAIL_CLUB_SELECT },
            clubSport: { select: { sport: { select: { key: true } } } },
          },
        },
        participants: { select: { userId: true } },
      },
    });
    if (!resa) return [];

    // Auto-garde : uniquement une vraie partie ouverte padel, à venir, avec place libre.
    const sportKey = resa.resource.clubSport.sport.key;
    if (resa.visibility !== 'PUBLIC' || resa.status !== 'CONFIRMED' || sportKey !== 'padel') return [];
    if (resa.startTime.getTime() <= Date.now()) return [];
    const maxPlayers = playerCount((resa.resource.attributes as { format?: string } | null)?.format);
    if (maxPlayers - resa.participants.length <= 0) return [];

    // Alertes actives du club retenant la partie — ponctuelles (fenêtre datée, déjà confinées
    // par le SQL) OU récurrentes (jour de semaine + heure locale, revalidées en JS ci-dessous par
    // alertCoversStart : Prisma ne sait pas comparer un jour de semaine). UNE seule requête
    // (pas deux) : ça évite d'avoir à discriminer les mocks Prisma par argument dans les tests.
    const clubAlerts = await prisma.matchAlert.findMany({
      where: {
        clubId: resa.resource.clubId,
        OR: [
          // ⚠️ Borné sur le DÉBUT de la partie, pas sa fin : une alerte retient ce qui
          // COMMENCE dans sa fenêtre (cf. `alertCoversStart`). Avec l'ancien `gte: endTime`,
          // une fenêtre plus courte que la partie ne sonnait jamais, en silence.
          { recurring: false, windowStart: { lte: resa.startTime }, windowEnd: { gte: resa.startTime } },
          { recurring: true, OR: [{ endsAt: null }, { endsAt: { gte: resa.startTime } }] },
        ],
      },
      select: {
        id: true, userId: true, targetLevelMin: true, targetLevelMax: true,
        recurring: true, daysOfWeek: true, fromHm: true, toHm: true, endsAt: true,
      },
    });
    const timezone = resa.resource.club.timezone;
    // Seul le DÉBUT de la partie est testé — même règle que les alertes de créneau.
    const alerts = clubAlerts.filter((a) => !a.recurring
      || alertCoversStart({ ...a, windowStart: null, windowEnd: null }, resa.startTime, timezone));
    if (alerts.length === 0) return [];

    // Retire l'organisateur / participants présents.
    const waitlistNotices = await prisma.waitlistRequest.findMany({ where: {
      matchId: reservationId, notifiedAt: { not: null },
    }, select: { userId: true } });
    const present = new Set([...resa.participants.map((p) => p.userId), ...(waitlistNotices ?? []).map(w => w.userId)]);
    let candidates = alerts.filter((a) => !present.has(a.userId));
    if (candidates.length === 0) return [];

    // Retire les alertes déjà notifiées pour cette partie (hit existant).
    const hits = await prisma.matchAlertHit.findMany({
      where: { reservationId, alertId: { in: candidates.map((a) => a.id) } },
      select: { alertId: true },
    });
    const hitSet = new Set(hits.map((h) => h.alertId));
    candidates = candidates.filter((a) => !hitSet.has(a.id));
    if (candidates.length === 0) return [];

    // Ne garde que les membres ACTIVE (un BLOCKED / retiré ne reçoit rien).
    const userIds = [...new Set(candidates.map((a) => a.userId))];
    const active = await prisma.clubMembership.findMany({
      where: { clubId: resa.resource.clubId, status: 'ACTIVE', userId: { in: userIds } },
      select: { userId: true },
    });
    const activeSet = new Set(active.map((m) => m.userId));

    // Niveaux (batch) — nécessaires pour les alertes SANS fourchette (repli « à mon niveau »).
    const levels = await this.ratingService.getLevelsBySport(userIds.map((userId) => ({ userId, sportKey })));
    const min = resa.targetLevelMin, max = resa.targetLevelMax;
    const matchOpenToAll = min == null && max == null;
    // Une alerte « prend » la partie si : partie ouverte à tous (sans fourchette) → toujours ;
    // sinon alerte AVEC fourchette → elle doit chevaucher celle de la partie ; sinon (alerte
    // sans fourchette) → repli sur le niveau calculé du joueur (comportement « à mon niveau »).
    const alertFires = (a: { userId: string; targetLevelMin: number | null; targetLevelMax: number | null }): boolean => {
      if (matchOpenToAll) return true;
      if (a.targetLevelMin != null && a.targetLevelMax != null) {
        return rangesOverlap(a.targetLevelMin, a.targetLevelMax, min, max);
      }
      const lvl = levels[`${a.userId}:${sportKey}`]?.level ?? null;
      return lvl != null && inRange(lvl, min, max);
    };

    // Regroupe par utilisateur retenu : hits pour TOUTES ses alertes couvrantes, 1 notif.
    const keep = candidates.filter((a) => activeSet.has(a.userId) && alertFires(a));
    if (keep.length === 0) return [];

    await prisma.matchAlertHit.createMany({
      data: keep.map((a) => ({ alertId: a.id, reservationId })),
      skipDuplicates: true,
    });

    const club = resa.resource.club;
    const brand = brandFromClub(club);
    const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
    const levelLabel = levelRangeLabel(min, max);
    const spotsLeft = maxPlayers - resa.participants.length;
    const url = clubAppUrl(club.slug, `/parties/${resa.id}`);
    const override = await emailTemplates.getOverride(club.id, 'open_match.alert');

    // Une notif par utilisateur retenu (on a besoin de son prénom/email → requête légère).
    const notifyIds = [...new Set(keep.map((a) => a.userId))];
    const users = await prisma.user.findMany({
      where: { id: { in: notifyIds } },
      select: { id: true, firstName: true, email: true },
    });

    const notified: string[] = [];
    for (const u of users) {
      if (!u.email) continue;
      const mail = renderClubEmail('open_match.alert', {
        prenom: u.firstName, terrain: resa.resource.name, date: dateLabel,
        club: club.name, niveau: levelLabel, phrase_places: placesPhrase(spotsLeft), lien: url,
      }, brand, override);
      try {
        await dispatch({
          userId: u.id, clubId: club.id, category: 'MY_GAMES', type: 'open_match.alert',
          title: 'Une partie correspond à ton alerte',
          body: `Une partie ouverte du ${dateLabel} correspond à ton alerte.`,
          url, data: { matchId: resa.id },
          email: { to: u.email, subject: mail.subject, html: mail.html, text: mail.text },
        });
        notified.push(u.id);
      } catch (err) {
        console.error('[matchAndNotify] envoi destinataire échoué', { userId: u.id, err });
      }
    }
    return notified;
  }
}
