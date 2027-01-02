import type { Prisma, Sex } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { fftNormalize } from './nameKey';
import { READABLE_IMPORT } from './fftRanking.service';

export const FFT_LIST_PAGE_SIZE = 50;
const MAX_WORDS = 5;

export type FftListQuery = { sex?: unknown; month?: unknown; league?: unknown; q?: unknown; page?: unknown };
export type FftListRow = {
  rank: number; lastName: string; firstName: string; league: string; evolution: string; tournaments: number;
  /** `null` : le classement chargé ne les donne pas. */
  points: number | null;
  /** Le rang mois par mois, du plus ancien au plus récent. Vide si un homonyme empêche de suivre. */
  history: { month: string; rank: number }[];
};
export type FftRankingList = {
  month: string | null; months: string[]; leagues: string[];
  total: number; page: number; pageSize: number; rows: FftListRow[];
};

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** Une ligue ne change pas dans une liste déjà chargée : on ne la recompte pas à chaque page. */
const leaguesByImport = new Map<string, string[]>();

async function leaguesOf(importId: string): Promise<string[]> {
  const known = leaguesByImport.get(importId);
  if (known) return known;
  const rows = await prisma.fftRankingEntry.findMany({ where: { importId }, distinct: ['league'], select: { league: true } });
  const leagues = rows.map((r) => r.league).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  if (leaguesByImport.size > 50) leaguesByImport.clear();
  leaguesByImport.set(importId, leagues);
  return leagues;
}

/**
 * Le classement FFT en tableau, pour un joueur CONNECTÉ : il nomme des gens qui ne sont pas sur Palova.
 * ⚠️ `READABLE_IMPORT` comme toute lecture : les fichiers aux rangs faux n'y paraissent pas.
 * Ni licence ni nationalité : rien que ce que l'écran montre.
 */
export async function listFftRanking(query: FftListQuery): Promise<FftRankingList> {
  const sex = text(query.sex) || 'MALE';
  const month = text(query.month);
  const pageAsked = query.page === undefined ? 1 : Number(query.page);
  if ((sex !== 'MALE' && sex !== 'FEMALE') || (month && !/^\d{4}-\d{2}$/.test(month))
    || !Number.isInteger(pageAsked) || pageAsked < 1) throw new Error('VALIDATION_ERROR');

  const imports = await prisma.fftRankingImport.findMany({
    where: { sex: sex as Sex, ...READABLE_IMPORT }, orderBy: { month: 'desc' }, select: { id: true, month: true },
  });
  const months = imports.map((i) => i.month);
  const imp = month ? imports.find((i) => i.month === month) : imports[0];
  if (!imp) return { month: null, months, leagues: [], total: 0, page: 1, pageSize: FFT_LIST_PAGE_SIZE, rows: [] };

  const league = text(query.league);
  const words = fftNormalize(text(query.q).slice(0, 80)).replace(/\|/g, ' ').split(' ').filter(Boolean).slice(0, MAX_WORDS);
  const where: Prisma.FftRankingEntryWhereInput = {
    importId: imp.id,
    ...(league ? { league } : {}),
    // Chaque mot, dans n'importe quel ordre : « paul martin » trouve « MARTIN Paul ».
    ...(words.length ? { AND: words.map((w) => ({ nameKey: { contains: w } })) } : {}),
  };
  const [total, leagues] = await Promise.all([prisma.fftRankingEntry.count({ where }), leaguesOf(imp.id)]);
  const page = Math.min(pageAsked, Math.max(1, Math.ceil(total / FFT_LIST_PAGE_SIZE)));
  const entries = await prisma.fftRankingEntry.findMany({
    where,
    // Les ex aequo sont nombreux : sans départage, une même ligne sauterait d'une page à l'autre.
    orderBy: [{ rank: 'asc' }, { nameKey: 'asc' }, { id: 'asc' }],
    skip: (page - 1) * FFT_LIST_PAGE_SIZE, take: FFT_LIST_PAGE_SIZE,
    select: { rank: true, lastName: true, firstName: true, nameKey: true, league: true, evolution: true, tournaments: true, points: true },
  });

  const histories = await historiesOf(imports.filter((i) => i.month <= imp.month), entries);
  return {
    month: imp.month, months, leagues, total, page, pageSize: FFT_LIST_PAGE_SIZE,
    rows: entries.map(({ nameKey, points, ...e }) => ({ ...e, points: points > 0 ? points : null, history: histories.get(`${nameKey}#${e.league}`) ?? [] })),
  };
}

/** ⚠️ Deux homonymes dans la même ligue un même mois : leurs courbes se mélangeraient, on n'en trace aucune. */
async function historiesOf(imports: { id: string; month: string }[], entries: { nameKey: string; league: string }[]) {
  const out = new Map<string, { month: string; rank: number }[]>();
  const keys = [...new Set(entries.map((e) => e.nameKey).filter(Boolean))];
  if (keys.length === 0 || imports.length < 2) return out;
  const monthOf = new Map(imports.map((i) => [i.id, i.month]));
  const rows = await prisma.fftRankingEntry.findMany({
    where: { importId: { in: imports.map((i) => i.id) }, nameKey: { in: keys } },
    select: { importId: true, nameKey: true, league: true, rank: true },
  });
  const ambiguous = new Set<string>();
  for (const r of rows) {
    const id = `${r.nameKey}#${r.league}`;
    const month = monthOf.get(r.importId)!;
    const list = out.get(id) ?? [];
    if (list.some((h) => h.month === month)) ambiguous.add(id);
    list.push({ month, rank: r.rank });
    out.set(id, list);
  }
  for (const id of ambiguous) out.delete(id);
  for (const list of out.values()) list.sort((a, b) => a.month.localeCompare(b.month));
  return out;
}
