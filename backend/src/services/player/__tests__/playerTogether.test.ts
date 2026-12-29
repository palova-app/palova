import { buildTogetherSummary, TogetherMatchRow } from '../playerTogether';

const row = (over: Partial<TogetherMatchRow>): TogetherMatchRow => ({
  viewerTeam: 1,
  playedAt: new Date('2026-07-01T10:00:00Z'),
  sets: [[6, 4], [6, 3]],
  winningTeam: 1,
  targetTeam: 1,
  ...over,
});

describe('buildTogetherSummary', () => {
  it('renvoie null si aucun match commun', () => {
    expect(buildTogetherSummary([])).toBeNull();
  });

  it('ignore une ligne où la cible n’apparaît pas dans le match (targetTeam undefined)', () => {
    expect(buildTogetherSummary([row({ targetTeam: undefined })])).toBeNull();
  });

  it('compte les matchs ENSEMBLE (même équipe que le lecteur), gagnés ou non', () => {
    const out = buildTogetherSummary([
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 1 }),  // ensemble, gagné
      row({ viewerTeam: 2, targetTeam: 2, winningTeam: 1 }),  // ensemble, perdu
    ]);
    expect(out).toMatchObject({ togetherPlayed: 2, togetherWins: 1, againstPlayed: 0 });
  });

  it('compte les matchs L’UN CONTRE L’AUTRE, et qui a gagné de chaque côté', () => {
    const out = buildTogetherSummary([
      row({ viewerTeam: 1, targetTeam: 2, winningTeam: 1 }), // le lecteur gagne
      row({ viewerTeam: 1, targetTeam: 2, winningTeam: 2 }), // la cible gagne
      row({ viewerTeam: 2, targetTeam: 1, winningTeam: 1 }), // la cible gagne (équipe 1)
    ]);
    expect(out).toMatchObject({ togetherPlayed: 0, againstPlayed: 3, viewerWinsAgainst: 1, targetWinsAgainst: 2 });
  });

  it('lastTogetherMatch = la PREMIÈRE ligne « ensemble » de la liste (déjà triée récent→ancien par l’appelant)', () => {
    const out = buildTogetherSummary([
      row({ viewerTeam: 1, targetTeam: 2, winningTeam: 1 }),                                    // contre, pas retenu
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 1, playedAt: new Date('2026-07-28T10:00:00Z'), sets: [[6, 4], [6, 2]] }), // ensemble, le plus récent
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 2, playedAt: new Date('2026-06-01T10:00:00Z') }), // ensemble, plus ancien
    ]);
    expect(out?.lastTogetherMatch).toEqual({
      playedAt: new Date('2026-07-28T10:00:00Z').toISOString(),
      sets: [[6, 4], [6, 2]],
      viewerTeam: 1,
    });
  });

  it('re-trie défensivement si l’appelant fournit les lignes triées ANCIEN→RÉCENT (ordre ascendant)', () => {
    const out = buildTogetherSummary([
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 2, playedAt: new Date('2026-06-01T10:00:00Z') }), // ensemble, plus ancien
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 1, playedAt: new Date('2026-07-28T10:00:00Z'), sets: [[6, 4], [6, 2]] }), // ensemble, le plus récent
      row({ viewerTeam: 1, targetTeam: 2, winningTeam: 1, playedAt: new Date('2026-07-15T10:00:00Z') }), // contre, pas retenu
    ]);
    expect(out?.lastTogetherMatch).toEqual({
      playedAt: new Date('2026-07-28T10:00:00Z').toISOString(),
      sets: [[6, 4], [6, 2]],
      viewerTeam: 1,
    });
  });

  it('mêle matchs ensemble et l’un contre l’autre dans le même bilan', () => {
    const out = buildTogetherSummary([
      row({ viewerTeam: 1, targetTeam: 1, winningTeam: 1 }),
      row({ viewerTeam: 1, targetTeam: 2, winningTeam: 2 }),
    ]);
    expect(out).toMatchObject({ togetherPlayed: 1, togetherWins: 1, againstPlayed: 1, viewerWinsAgainst: 0, targetWinsAgainst: 1 });
  });
});
