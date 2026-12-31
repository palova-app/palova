import { resolveFftState, type FftEntryView } from '../linkState';

const e = (league: string, rank: number): FftEntryView =>
  ({ rank, lastName: 'MARTIN', firstName: 'Paul', nationality: 'FRA', league, tournaments: 3, evolution: '=' });
const base = { hasImport: true, sexKnown: true, link: null, linkMatches: [], ownMatches: [], rejectedLeagues: [] };

describe('resolveFftState', () => {
  it('sans import lisible', () => {
    expect(resolveFftState({ ...base, hasImport: false })).toEqual({ kind: 'NO_IMPORT' });
  });
  it('sexe inconnu et aucun lien', () => {
    expect(resolveFftState({ ...base, sexKnown: false })).toEqual({ kind: 'SEX_REQUIRED' });
  });
  it('aucun candidat', () => {
    expect(resolveFftState(base)).toEqual({ kind: 'NOT_FOUND', reconfirm: false });
  });
  it('lien retrouvé : exactement une ligne de sa ligue', () => {
    const s = resolveFftState({ ...base, link: { league: 'OCCITANIE', confirmedBy: 'PLAYER' },
      linkMatches: [e('OCCITANIE', 40), e('BRETAGNE', 90)] });
    expect(s).toEqual({ kind: 'LINKED', entry: e('OCCITANIE', 40), confirmedBy: 'PLAYER' });
  });
  it('lien perdu ce mois : on repropose, marqué à reconfirmer', () => {
    const s = resolveFftState({ ...base, link: { league: 'OCCITANIE', confirmedBy: 'CLUB' },
      linkMatches: [], ownMatches: [e('BRETAGNE', 90)] });
    expect(s).toEqual({ kind: 'CANDIDATES', reconfirm: true, candidates: [{ ...e('BRETAGNE', 90), confirmable: true }] });
  });
  it('automatique : un seul joueur de ce nom en France, dans la région de son club', () => {
    const inOwnRegion = (l: string) => l === 'OCCITANIE';
    expect(resolveFftState({ ...base, inOwnRegion, ownMatches: [e('OCCITANIE', 40)] }))
      .toEqual({ kind: 'LINKED', entry: e('OCCITANIE', 40), confirmedBy: 'AUTO' });
    // Autre région, homonyme ailleurs, ou homonyme déjà refusé : on demande.
    expect(resolveFftState({ ...base, inOwnRegion, ownMatches: [e('BRETAGNE', 40)] }).kind).toBe('CANDIDATES');
    const two = [e('OCCITANIE', 40), e('BRETAGNE', 9)];
    expect(resolveFftState({ ...base, inOwnRegion, ownMatches: two }).kind).toBe('CANDIDATES');
    expect(resolveFftState({ ...base, inOwnRegion, ownMatches: two, rejectedLeagues: ['BRETAGNE'] }).kind).toBe('CANDIDATES');
  });
  it("jamais de choix entre deux homonymes d'une même ligue", () => {
    const s = resolveFftState({ ...base, ownMatches: [e('OCCITANIE', 40), e('OCCITANIE', 70), e('BRETAGNE', 9)] });
    expect(s.kind).toBe('CANDIDATES');
    if (s.kind !== 'CANDIDATES') return;
    expect(s.candidates.map((c) => c.confirmable)).toEqual([false, false, true]);
  });
  it('un lien sur une ligue devenue ambiguë repasse en candidats', () => {
    const s = resolveFftState({ ...base, link: { league: 'OCCITANIE', confirmedBy: 'PLAYER' },
      linkMatches: [e('OCCITANIE', 40), e('OCCITANIE', 70)], ownMatches: [e('OCCITANIE', 40), e('OCCITANIE', 70)] });
    expect(s).toMatchObject({ kind: 'CANDIDATES', reconfirm: true });
  });
  it('les ligues refusées ne sont plus proposées', () => {
    expect(resolveFftState({ ...base, ownMatches: [e('OCCITANIE', 40)], rejectedLeagues: ['OCCITANIE'] }))
      .toEqual({ kind: 'NOT_FOUND', reconfirm: false });
  });
});
