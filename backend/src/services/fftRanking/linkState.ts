export type FftEntryView = {
  rank: number; lastName: string; firstName: string; nationality: string;
  league: string; tournaments: number; evolution: string;
};
/** `nameKey` désigne la fiche choisie : elle peut être écrite un peu autrement que le compte. */
export type FftCandidate = FftEntryView & { nameKey?: string; confirmable: boolean };

export type FftStateView =
  | { kind: 'NO_IMPORT' }
  | { kind: 'SEX_REQUIRED' }
  | { kind: 'NOT_FOUND'; reconfirm: boolean }
  | { kind: 'CANDIDATES'; reconfirm: boolean; near?: boolean; candidates: FftCandidate[] }
  | { kind: 'LINKED'; entry: FftEntryView; confirmedBy: 'PLAYER' | 'CLUB' | 'AUTO' };

/**
 * Le SEUL juge de « où en est le lien de ce joueur ». Calculé à la LECTURE : un lien n'est
 * donc jamais faux après un import. ⚠️ Jamais de choix automatique entre deux homonymes.
 * `AUTO` : un SEUL joueur classé en France porte ce nom, et il est dans la ligue d'un club du
 * joueur. Rien n'est écrit en base : un homonyme qui apparaît le mois suivant fait redemander.
 */
export function resolveFftState(input: {
  hasImport: boolean;
  sexKnown: boolean;
  link: { league: string; confirmedBy: 'PLAYER' | 'CLUB' } | null;
  linkMatches: FftEntryView[];
  ownMatches: FftEntryView[];
  rejectedLeagues: string[];
  /** La ligue est-elle celle d'un club du joueur ? Absent = on ne sait pas, donc jamais d'automatique. */
  inOwnRegion?: (league: string) => boolean;
}): FftStateView {
  if (!input.hasImport) return { kind: 'NO_IMPORT' };
  const { link } = input;
  if (link) {
    const same = input.linkMatches.filter((x) => x.league === link.league);
    if (same.length === 1) return { kind: 'LINKED', entry: same[0], confirmedBy: link.confirmedBy };
  } else if (!input.sexKnown) {
    return { kind: 'SEX_REQUIRED' };
  }
  const reconfirm = link !== null;
  const pool = input.ownMatches.filter((x) => !input.rejectedLeagues.includes(x.league));
  if (pool.length === 0) return { kind: 'NOT_FOUND', reconfirm };
  if (!link && input.ownMatches.length === 1 && pool.length === 1 && input.inOwnRegion?.(pool[0].league)) {
    return { kind: 'LINKED', entry: pool[0], confirmedBy: 'AUTO' };
  }
  const perLeague = new Map<string, number>();
  for (const x of pool) perLeague.set(x.league, (perLeague.get(x.league) ?? 0) + 1);
  return {
    kind: 'CANDIDATES', reconfirm,
    candidates: pool.map((x) => ({ ...x, confirmable: perLeague.get(x.league) === 1 })),
  };
}
