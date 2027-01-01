import { Sex } from '@prisma/client';
import { reportError } from '../../observability/reportError';
import { prisma } from '../../db/prisma';
import { fftNameKey, isAnonymousFftName } from './nameKey';
import { publicationFor, monthsBefore, nextFftPublication, monthOf, daysSince, type FftPublication } from './fftCalendar';
import { resolveFftState, type FftCandidate, type FftEntryView, type FftStateView } from './linkState';
import { FFT_NEAR_MAX, isNearFftName, leagueMatchesRegion, nearNameFilters } from './nameMatch';
import type { FftRow, ParsedFftRanking } from './pdfRanking';

/** `express.json()` garde sa limite de 100 ko : 500 lignes ≈ 55 ko. */
export const FFT_ROWS_PER_CALL = 500;
export const FFT_RETENTION_MONTHS = 12;
export const FFT_LATE_AFTER_DAYS = 7;

/**
 * Les seuls classements LUS. ⚠️ Tout ce qui a été chargé avant le 2026-12-31, à la main compris,
 * vient de fichiers aux rangs faux : on ne l'affiche plus, et aucun tournoi ne s'en sert. Les lignes
 * restent en base, rien n'est effacé. TOUTE lecture d'un import passe par ce filtre.
 */
export const READABLE_IMPORT = {
  completedAt: { not: null },
  importedAt: { gte: new Date('2026-12-31T00:00:00Z') },
  NOT: { sourceLabel: { contains: 'ancienne-source.example' } },
};

export type FftRankingMeta = { month: string; publishedAt: string; publishedOfficial: boolean; exportedAt: string | null };
export type FftBadge = Pick<FftEntryView, 'rank' | 'league' | 'tournaments' | 'evolution'> & FftRankingMeta;
/** Le rang d'un joueur vu depuis un tournoi. `confirmed` = fiche confirmée, ou trouvée sans doute possible (`AUTO`) ; sinon, simple proposition. */
export type FftRankHint = { rank: number; league: string; confirmed: boolean; month: string };
export type FftActor = { userId: string; source: 'PLAYER' | 'CLUB' };

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const ENTRY_SELECT = { rank: true, lastName: true, firstName: true, nationality: true, league: true, tournaments: true, evolution: true, nameKey: true } as const;
const USER_SELECT = {
  id: true, sex: true, firstName: true, lastName: true, fftLink: true, fftRejections: true,
  clubMemberships: { select: { club: { select: { region: true } } } },
} as const;

/** « Cette ligue est-elle celle d'un des clubs du joueur ? » */
function regionJudge(user: { clubMemberships?: { club: { region: string | null } }[] }) {
  const regions = (user.clubMemberships ?? []).map((m) => m.club.region).filter((r): r is string => !!r);
  return (league: string) => regions.some((r) => leagueMatchesRegion(league, r));
}

function validRow(r: FftRow): boolean {
  return !!r && Number.isInteger(r.rank) && r.rank > 0 && typeof r.lastName === 'string' && typeof r.firstName === 'string'
    && typeof r.league === 'string' && Number.isInteger(r.points) && Number.isInteger(r.tournaments);
}

/**
 * Classement FFT — le SEUL chemin d'écriture (chargement automatique ET repli manuel) et la
 * seule lecture du lien joueur ↔ FFT. Spec : note interne 2026-09-29-classement-fft-lot1-design.md.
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
    return prisma.fftRankingImport.findFirst({ where: { sex, ...READABLE_IMPORT }, orderBy: { month: 'desc' } });
  }

  completedFor(month: string, sex: Sex) {
    return prisma.fftRankingImport.findFirst({ where: { month, sex, ...READABLE_IMPORT } });
  }

  private meta(imp: { month: string; publishedAt: Date; publishedOfficial: boolean; fftExportedAt: Date | null }): FftRankingMeta {
    return { month: imp.month, publishedAt: isoDate(imp.publishedAt)!, publishedOfficial: imp.publishedOfficial, exportedAt: isoDate(imp.fftExportedAt) };
  }

  async stateFor(userId: string): Promise<{ ranking: FftRankingMeta | null; state: FftStateView }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: USER_SELECT,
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
    const inOwnRegion = regionJudge(user);
    let state = resolveFftState({
      inOwnRegion,
      hasImport: !!imp,
      sexKnown: !!user.sex,
      link: link ? { league: link.league, confirmedBy: link.confirmedBy } : null,
      linkMatches: link ? entries.filter((x) => x.nameKey === link.nameKey).map(view) : [],
      ownMatches: entries.filter((x) => x.nameKey === ownKey).map(view),
      rejectedLeagues: (user.fftRejections ?? []).filter((r) => r.nameKey === ownKey).map((r) => r.league),
    });
    if (imp && ownKey && user.sex && state.kind === 'NOT_FOUND') {
      const near = await this.nearCandidates(imp.id, ownKey, user.fftRejections ?? [], inOwnRegion);
      if (near.length) state = { kind: 'CANDIDATES', reconfirm: state.reconfirm, near: true, candidates: near };
    }
    return { ranking: imp ? this.meta(imp) : null, state };
  }

  /** Personne sous le nom exact : les fiches dont le nom s'écrit presque pareil, la région du joueur d'abord. */
  private async nearCandidates(
    importId: string, ownKey: string, rejections: { nameKey: string; league: string }[], inOwnRegion: (league: string) => boolean,
  ): Promise<FftCandidate[]> {
    const rows = await prisma.fftRankingEntry.findMany({
      where: { importId, OR: nearNameFilters(ownKey) }, select: ENTRY_SELECT,
    });
    const id = (x: { nameKey: string; league: string }) => `${x.nameKey}#${x.league}`;
    const refused = new Set(rejections.map(id));
    const kept = rows.filter((x) => isNearFftName(ownKey, x.nameKey) && !refused.has(id(x)));
    const same = (x: (typeof rows)[number]) => kept.filter((y) => id(y) === id(x)).length;
    return kept
      .sort((a, b) => Number(inOwnRegion(b.league)) - Number(inOwnRegion(a.league)) || a.rank - b.rank)
      .slice(0, FFT_NEAR_MAX)
      .map((x) => ({ ...x, confirmable: same(x) === 1 }));
  }

  async badgeFor(userId: string): Promise<FftBadge | null> {
    const { ranking, state } = await this.stateFor(userId);
    // ⚠️ Fiche PUBLIQUE : seule une fiche confirmée s'y affiche, jamais une trouvaille automatique.
    if (!ranking || state.kind !== 'LINKED' || state.confirmedBy === 'AUTO') return null;
    const { rank, league, tournaments, evolution } = state.entry;
    return { rank, league, tournaments, evolution, ...ranking };
  }

  /**
   * Les rangs de plusieurs joueurs d'un coup (requêtes en nombre FIXE, le cockpit en porte cent).
   * Même juge que la fiche (`resolveFftState`). ⚠️ Un joueur qui a plusieurs homonymes possibles
   * n'a PAS de rang ici : en choisir un serait choisir au hasard.
   */
  async ranksFor(userIds: string[]): Promise<Map<string, FftRankHint>> {
    const out = new Map<string, FftRankHint>();
    if (userIds.length === 0) return out;
    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: USER_SELECT,
    });
    const sexOf = (u: (typeof users)[number]) => u.fftLink?.sex ?? u.sex;
    for (const sex of ['MALE', 'FEMALE'] as const) {
      const group = users.filter((u) => sexOf(u) === sex);
      if (group.length === 0) continue;
      const imp = await this.latestCompleted(sex);
      if (!imp) continue;
      const keys = [...new Set(group.flatMap((u) => [fftNameKey(u.lastName, u.firstName), u.fftLink?.nameKey]))]
        .filter((k): k is string => !!k);
      if (keys.length === 0) continue;
      const entries = await prisma.fftRankingEntry.findMany({ where: { importId: imp.id, nameKey: { in: keys } }, select: ENTRY_SELECT });
      for (const u of group) {
        const ownKey = fftNameKey(u.lastName, u.firstName);
        const link = u.fftLink;
        const state = resolveFftState({
          hasImport: true, sexKnown: !!u.sex, inOwnRegion: regionJudge(u),
          link: link ? { league: link.league, confirmedBy: link.confirmedBy } : null,
          linkMatches: link ? entries.filter((x) => x.nameKey === link.nameKey) : [],
          ownMatches: ownKey ? entries.filter((x) => x.nameKey === ownKey) : [],
          rejectedLeagues: u.fftRejections.filter((r) => r.nameKey === ownKey).map((r) => r.league),
        });
        if (state.kind === 'LINKED') out.set(u.id, { rank: state.entry.rank, league: state.entry.league, confirmed: true, month: imp.month });
        else if (state.kind === 'CANDIDATES' && state.candidates.length === 1) {
          const [c] = state.candidates;
          out.set(u.id, { rank: c.rank, league: c.league, confirmed: false, month: imp.month });
        }
      }
    }
    return out;
  }

  /**
   * Même chose pour un tournoi : padel seulement (la liste FFT chargée est celle du padel), et
   * jamais bloquant — une panne du classement ne doit pas empêcher une inscription.
   */
  async tournamentRanks(sportKey: string | undefined, userIds: string[]): Promise<Map<string, FftRankHint>> {
    if (sportKey !== 'padel') return new Map();
    try {
      return await this.ranksFor(userIds);
    } catch (e) {
      reportError(e, { source: 'fftRanking:tournamentRanks' });
      return new Map();
    }
  }

  // ── Lien ─────────────────────────────────────────────────────────────────────────────
  private async subject(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, sex: true, firstName: true, lastName: true } });
    if (!user) throw new Error('USER_NOT_FOUND');
    return user;
  }

  /** `chosenKey` : la fiche proposée quand elle ne porte pas exactement le nom du compte. */
  async confirm(userId: string, league: string, by: FftActor, chosenKey?: string): Promise<void> {
    const user = await this.subject(userId);
    if (!user.sex) throw new Error('FFT_SEX_REQUIRED');
    const existing = await prisma.fftPlayerLink.findUnique({ where: { userId } });
    // Le lien est l'identité du joueur : le club ne réécrit jamais ce qu'il a confirmé lui-même.
    if (existing?.confirmedBy === 'PLAYER' && by.source === 'CLUB') throw new Error('FFT_LINK_OWNED_BY_PLAYER');
    const imp = await this.latestCompleted(user.sex);
    const nameKey = this.claimableKey(user, chosenKey);
    if (!imp || !nameKey) throw new Error('FFT_CANDIDATE_NOT_FOUND');
    const same = await prisma.fftRankingEntry.findMany({ where: { importId: imp.id, nameKey, league }, select: { league: true } });
    if (same.length === 0) throw new Error('FFT_CANDIDATE_NOT_FOUND');
    // ⚠️ Deux homonymes dans la même ligue : choisir l'un serait choisir au hasard.
    if (same.length > 1) throw new Error('FFT_CANDIDATE_AMBIGUOUS');
    const data = { sex: user.sex, nameKey, league, confirmedBy: by.source, confirmedByUserId: by.userId, confirmedAt: new Date() };
    await prisma.fftPlayerLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    await prisma.fftCandidateRejection.deleteMany({ where: { userId, nameKey, league } });
  }

  /** ⚠️ On ne s'attribue que son nom, ou un nom presque pareil : jamais une fiche quelconque. */
  private claimableKey(user: { lastName: string; firstName: string }, chosenKey?: string): string {
    const own = fftNameKey(user.lastName, user.firstName);
    return !chosenKey || chosenKey === own ? own : isNearFftName(own, chosenKey) ? chosenKey : '';
  }

  /** « Ce n'est pas moi » : retire le lien s'il porte sur cette ligue, et ne la repropose plus. */
  async reject(userId: string, league: string, by: FftActor, chosenKey?: string): Promise<void> {
    const user = await this.subject(userId);
    const link = await prisma.fftPlayerLink.findUnique({ where: { userId } });
    if (link && link.league === league && (!chosenKey || chosenKey === link.nameKey)) {
      if (link.confirmedBy === 'PLAYER' && by.source === 'CLUB') throw new Error('FFT_LINK_OWNED_BY_PLAYER');
      await prisma.fftPlayerLink.delete({ where: { userId } });
    }
    const nameKey = link?.league === league && (!chosenKey || chosenKey === link.nameKey) ? link.nameKey : this.claimableKey(user, chosenKey);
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
