import { Sex } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { fftNameKey, isAnonymousFftName } from './nameKey';
import { publicationFor, monthsBefore, nextFftPublication, monthOf, daysSince, type FftPublication } from './fftCalendar';
import { resolveFftState, type FftEntryView, type FftStateView } from './linkState';
import type { FftRow, ParsedFftRanking } from './pdfRanking';

/** `express.json()` garde sa limite de 100 ko : 500 lignes ≈ 55 ko. */
export const FFT_ROWS_PER_CALL = 500;
export const FFT_RETENTION_MONTHS = 12;
export const FFT_LATE_AFTER_DAYS = 7;

export type FftRankingMeta = { month: string; publishedAt: string; publishedOfficial: boolean; exportedAt: string | null };
export type FftBadge = Pick<FftEntryView, 'rank' | 'league' | 'tournaments' | 'evolution'> & FftRankingMeta;
export type FftActor = { userId: string; source: 'PLAYER' | 'CLUB' };

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const ENTRY_SELECT = { rank: true, lastName: true, firstName: true, nationality: true, league: true, tournaments: true, evolution: true, nameKey: true } as const;

function validRow(r: FftRow): boolean {
  return !!r && Number.isInteger(r.rank) && r.rank > 0 && typeof r.lastName === 'string' && typeof r.firstName === 'string'
    && typeof r.league === 'string' && Number.isInteger(r.points) && Number.isInteger(r.tournaments);
}

/**
 * Classement FFT — le SEUL chemin d'écriture (chargement automatique ET repli manuel) et la
 * seule lecture du lien joueur ↔ FFT. Spec : docs/superpowers/specs/2026-09-29-classement-fft-lot1-design.md.
 */
export class FftRankingService {
  // ── Import ──────────────────────────────────────────────────────────────────────────
  async beginImport(input: { month: string; sex: Sex; total: number; exportedAt: string | null; sourceLabel: string; byUserId: string | null }): Promise<{ id: string }> {
    if (!/^\d{4}-\d{2}$/.test(input.month) || !Number.isInteger(input.total) || input.total <= 0
      || (input.sex !== 'MALE' && input.sex !== 'FEMALE')
      || (input.exportedAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.exportedAt))) throw new Error('VALIDATION_ERROR');
    const pub = publicationFor(input.month);
    await prisma.fftRankingImport.deleteMany({ where: { month: input.month, sex: input.sex } });
    const created = await prisma.fftRankingImport.create({
      data: {
        month: input.month, sex: input.sex, rowCount: input.total,
        publishedAt: new Date(`${pub.date}T00:00:00Z`), publishedOfficial: pub.official,
        fftExportedAt: input.exportedAt ? new Date(`${input.exportedAt}T00:00:00Z`) : null,
        sourceLabel: input.sourceLabel.slice(0, 200), importedByUserId: input.byUserId,
      },
    });
    return { id: created.id };
  }

  async appendRows(importId: string, rows: FftRow[]): Promise<{ added: number }> {
    const imp = await prisma.fftRankingImport.findUnique({ where: { id: importId } });
    if (!imp) throw new Error('FFT_IMPORT_NOT_FOUND');
    if (imp.completedAt) throw new Error('FFT_IMPORT_COMPLETED');
    if (!Array.isArray(rows) || rows.length > FFT_ROWS_PER_CALL) throw new Error('FFT_ROWS_TOO_MANY');
    if (!rows.every(validRow)) throw new Error('VALIDATION_ERROR');
    await prisma.fftRankingEntry.createMany({
      data: rows.map((r) => ({
        importId, rank: r.rank, lastName: r.lastName, firstName: r.firstName,
        // « Joueur anonyme » garde sa place dans le total mais n'est proposé à personne.
        nameKey: isAnonymousFftName(r.rawName ?? `${r.lastName} ${r.firstName}`) ? '' : fftNameKey(r.lastName, r.firstName),
        nationality: r.nationality ?? '', league: r.league, points: r.points,
        evolution: r.evolution ?? '', tournaments: r.tournaments,
      })),
    });
    return { added: rows.length };
  }

  /** ⚠️ Un import n'est LU qu'une fois complet : une coupure au milieu ne publie jamais une demi-liste. */
  async completeImport(importId: string): Promise<{ rowCount: number }> {
    const imp = await prisma.fftRankingImport.findUnique({ where: { id: importId } });
    if (!imp) throw new Error('FFT_IMPORT_NOT_FOUND');
    const count = await prisma.fftRankingEntry.count({ where: { importId } });
    if (count !== imp.rowCount) throw new Error('FFT_IMPORT_TOTAL_MISMATCH');
    await prisma.fftRankingImport.update({ where: { id: importId }, data: { completedAt: new Date() } });
    // 136 000 personnes, la plupart hors Palova : rien au-delà du besoin.
    await prisma.fftRankingImport.deleteMany({ where: { month: { lt: monthsBefore(imp.month, FFT_RETENTION_MONTHS) } } });
    return { rowCount: count };
  }

  async importParsed(p: ParsedFftRanking, sourceLabel: string, byUserId: string | null): Promise<{ rowCount: number }> {
    const { id } = await this.beginImport({ month: p.month, sex: p.sex, total: p.total, exportedAt: p.exportedAt, sourceLabel, byUserId });
    for (let i = 0; i < p.rows.length; i += FFT_ROWS_PER_CALL) await this.appendRows(id, p.rows.slice(i, i + FFT_ROWS_PER_CALL));
    return this.completeImport(id);
  }

  // ── Lecture ─────────────────────────────────────────────────────────────────────────
  latestCompleted(sex: Sex) {
    return prisma.fftRankingImport.findFirst({ where: { sex, completedAt: { not: null } }, orderBy: { month: 'desc' } });
  }

  completedFor(month: string, sex: Sex) {
    return prisma.fftRankingImport.findFirst({ where: { month, sex, completedAt: { not: null } } });
  }

  private meta(imp: { month: string; publishedAt: Date; publishedOfficial: boolean; fftExportedAt: Date | null }): FftRankingMeta {
    return { month: imp.month, publishedAt: isoDate(imp.publishedAt)!, publishedOfficial: imp.publishedOfficial, exportedAt: isoDate(imp.fftExportedAt) };
  }

  async stateFor(userId: string): Promise<{ ranking: FftRankingMeta | null; state: FftStateView }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, sex: true, firstName: true, lastName: true, fftLink: true, fftRejections: true },
    });
    if (!user) throw new Error('USER_NOT_FOUND');
    const link = user.fftLink;
    const sex = link?.sex ?? user.sex;
    if (!sex) return { ranking: null, state: { kind: 'SEX_REQUIRED' } };
    const imp = await this.latestCompleted(sex);
    const ownKey = fftNameKey(user.lastName, user.firstName);
    const keys = [...new Set([ownKey, link?.nameKey].filter((k): k is string => !!k))];
    const entries = imp && keys.length
      ? await prisma.fftRankingEntry.findMany({ where: { importId: imp.id, nameKey: { in: keys } }, select: ENTRY_SELECT, take: 40 })
      : [];
    const view = (x: (typeof entries)[number]): FftEntryView => ({
      rank: x.rank, lastName: x.lastName, firstName: x.firstName, nationality: x.nationality,
      league: x.league, tournaments: x.tournaments, evolution: x.evolution,
    });
    const state = resolveFftState({
      hasImport: !!imp,
      sexKnown: !!user.sex,
      link: link ? { league: link.league, confirmedBy: link.confirmedBy } : null,
      linkMatches: link ? entries.filter((x) => x.nameKey === link.nameKey).map(view) : [],
      ownMatches: entries.filter((x) => x.nameKey === ownKey).map(view),
      rejectedLeagues: (user.fftRejections ?? []).filter((r) => r.nameKey === ownKey).map((r) => r.league),
    });
    return { ranking: imp ? this.meta(imp) : null, state };
  }

  async badgeFor(userId: string): Promise<FftBadge | null> {
    const { ranking, state } = await this.stateFor(userId);
    if (!ranking || state.kind !== 'LINKED') return null;
    const { rank, league, tournaments, evolution } = state.entry;
    return { rank, league, tournaments, evolution, ...ranking };
  }

  // ── Lien ─────────────────────────────────────────────────────────────────────────────
  private async subject(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, sex: true, firstName: true, lastName: true } });
    if (!user) throw new Error('USER_NOT_FOUND');
    return user;
  }

  async confirm(userId: string, league: string, by: FftActor): Promise<void> {
    const user = await this.subject(userId);
    if (!user.sex) throw new Error('FFT_SEX_REQUIRED');
    const existing = await prisma.fftPlayerLink.findUnique({ where: { userId } });
    // Le lien est l'identité du joueur : le club ne réécrit jamais ce qu'il a confirmé lui-même.
    if (existing?.confirmedBy === 'PLAYER' && by.source === 'CLUB') throw new Error('FFT_LINK_OWNED_BY_PLAYER');
    const imp = await this.latestCompleted(user.sex);
    const nameKey = fftNameKey(user.lastName, user.firstName);
    if (!imp || !nameKey) throw new Error('FFT_CANDIDATE_NOT_FOUND');
    const same = await prisma.fftRankingEntry.findMany({ where: { importId: imp.id, nameKey, league }, select: { league: true } });
    if (same.length === 0) throw new Error('FFT_CANDIDATE_NOT_FOUND');
    // ⚠️ Deux homonymes dans la même ligue : choisir l'un serait choisir au hasard.
    if (same.length > 1) throw new Error('FFT_CANDIDATE_AMBIGUOUS');
    const data = { sex: user.sex, nameKey, league, confirmedBy: by.source, confirmedByUserId: by.userId, confirmedAt: new Date() };
    await prisma.fftPlayerLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    await prisma.fftCandidateRejection.deleteMany({ where: { userId, nameKey, league } });
  }

  /** « Ce n'est pas moi » : retire le lien s'il porte sur cette ligue, et ne la repropose plus. */
  async reject(userId: string, league: string, by: FftActor): Promise<void> {
    const user = await this.subject(userId);
    const link = await prisma.fftPlayerLink.findUnique({ where: { userId } });
    if (link && link.league === league) {
      if (link.confirmedBy === 'PLAYER' && by.source === 'CLUB') throw new Error('FFT_LINK_OWNED_BY_PLAYER');
      await prisma.fftPlayerLink.delete({ where: { userId } });
    }
    const nameKey = link?.league === league ? link.nameKey : fftNameKey(user.lastName, user.firstName);
    if (!nameKey) return;
    await prisma.fftCandidateRejection.upsert({
      where: { userId_nameKey_league: { userId, nameKey, league } },
      create: { userId, nameKey, league },
      update: {},
    });
  }

  async assertClubMember(clubId: string, userId: string): Promise<void> {
    const m = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } } });
    if (!m) throw new Error('MEMBER_NOT_FOUND');
  }

  // ── Écran super-admin ───────────────────────────────────────────────────────────────
  async status(now = new Date()) {
    const [male, female] = await Promise.all([this.latestCompleted('MALE'), this.latestCompleted('FEMALE')]);
    const view = (i: typeof male) => i && { ...this.meta(i), rowCount: i.rowCount, importedAt: i.importedAt.toISOString() };
    const months = [male?.month, female?.month].filter((m): m is string => !!m).sort();
    // Juge sur le sexe le MOINS avancé : un seul sexe importé laisse le mois courant en attente.
    const next: FftPublication = months.length === 2 ? nextFftPublication(months[0]) : publicationFor(monthOf(now));
    const late = daysSince(next.date, now) > FFT_LATE_AFTER_DAYS;
    const fetches = await prisma.fftRankingFetch.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
    return { imports: { MALE: view(male), FEMALE: view(female) }, next, late, fetches };
  }

  logFetch(entry: { month: string; sex: Sex; url: string; ok: boolean; reason?: string }) {
    return prisma.fftRankingFetch.create({ data: { ...entry, reason: entry.reason ?? null } });
  }

  async alertAlreadySent(month: string): Promise<boolean> {
    return !!(await prisma.fftRankingAlert.findUnique({ where: { month } }));
  }

  markAlertSent(month: string) {
    return prisma.fftRankingAlert.create({ data: { month } });
  }
}
