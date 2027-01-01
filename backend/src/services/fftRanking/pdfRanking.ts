/** Un classement prêt à être enregistré, quelle que soit sa provenance. */
export type FftRow = {
  rank: number; lastName: string; firstName: string; rawName: string;
  nationality: string; league: string; points: number; evolution: string; tournaments: number;
};
export type ParsedFftRanking = {
  sex: 'MALE' | 'FEMALE'; month: string; total: number; exportedAt: string; rows: FftRow[];
};
