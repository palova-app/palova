import { needsSending, parseClubLocal, planConvocations, toClubLocal, type PlanMatch } from '../convocations';
import { buildBracket } from '../bracket';
import { composeSlots } from '../compose';
import { fillFirstRound } from '../flow';

const start = new Date('2026-12-23T17:00:00Z');
const minutesAfter = (d: Date) => (d.getTime() - start.getTime()) / 60_000;

/** Un VRAI tableau du moteur, pas une maquette : c'est lui qui place les exemptés. */
function realMatches(n: number): { regIds: string[]; matches: PlanMatch[] } {
  const comp = composeSlots(n, 'SEEDED', () => 0.5);
  const engine = buildBracket(comp.size);
  fillFirstRound(engine, comp.slots);
  const reg = (s: unknown) => (s && s !== 'BYE' ? `r${(s as { team: number }).team}` : null);
  return {
    regIds: Array.from({ length: n }, (_, i) => `r${i + 1}`),
    matches: engine.map((m) => ({
      id: m.key, round: m.round, position: m.position,
      teamARegistrationId: reg(m.slots[0]), teamBRegistrationId: reg(m.slots[1]),
      teamABye: m.slots[0] === 'BYE', teamBBye: m.slots[1] === 'BYE',
      winnerToMatchId: m.winnerTo?.key ?? null,
    })),
  };
}

describe('planConvocations', () => {
  it('16 paires, 4 terrains : deux vagues de 8 paires', () => {
    const times = planConvocations({ ...realMatches(16), start, matchMinutes: 45, courts: 4 });
    const m = [...times.values()].map(minutesAfter);
    expect(m.filter((x) => x === 0)).toHaveLength(8);
    expect(m.filter((x) => x === 45)).toHaveLength(8);
  });

  it('12 paires : les 4 exemptées arrivent après le premier tour, jamais au début', () => {
    const { regIds, matches } = realMatches(12);
    const times = planConvocations({ regIds, matches, start, matchMinutes: 45, courts: 2 });
    const exempt = matches.filter((m) => m.round === 1 && m.teamABye !== m.teamBBye)
      .map((m) => m.teamARegistrationId ?? m.teamBRegistrationId!);
    expect(exempt).toHaveLength(4);
    // 4 matchs sur 2 terrains = 2 vagues ; les exemptées entrent donc au plus tôt à la 3e.
    for (const id of exempt) expect(minutesAfter(times.get(id)!)).toBeGreaterThanOrEqual(90);
  });

  it.each(Array.from({ length: 47 }, (_, i) => i + 4))('%i paires : chacune a une heure, et jamais plus de matchs que de terrains au premier tour', (n) => {
    const { regIds, matches } = realMatches(n);
    const times = planConvocations({ regIds, matches, start, matchMinutes: 30, courts: 3 });
    expect(times.size).toBe(n);
    const perWave = new Map<number, number>();
    for (const m of matches.filter((x) => x.round === 1 && !x.teamABye && !x.teamBBye)) {
      const a = times.get(m.teamARegistrationId!)!;
      expect(times.get(m.teamBRegistrationId!)).toEqual(a);
      perWave.set(a.getTime(), (perWave.get(a.getTime()) ?? 0) + 1);
    }
    for (const count of perWave.values()) expect(count).toBeLessThanOrEqual(3);
  });

  it('sans tirage, tout le monde au début', () => {
    const times = planConvocations({ regIds: ['a', 'b'], matches: [], start, matchMinutes: 45, courts: 1 });
    expect([...times.values()]).toEqual([start, start]);
  });
});

describe('heures du club', () => {
  it('aller-retour, hiver et été', () => {
    expect(parseClubLocal('2026-12-23T18:00', 'Europe/Paris')).toEqual(start);
    expect(parseClubLocal('2026-07-23T18:00', 'Europe/Paris')).toEqual(new Date('2026-07-23T16:00:00Z'));
    expect(toClubLocal(start, 'Europe/Paris')).toBe('2026-12-23T18:00');
  });
  it.each([undefined, null, '', '18:00', '2026-12-23', '2026-13-45T18:00', 42])('refuse %p', (v) => {
    expect(() => parseClubLocal(v, 'Europe/Paris')).toThrow('VALIDATION_ERROR');
  });
});

describe('needsSending', () => {
  it('nouvelle ou changée = oui ; identique ou sans heure = non', () => {
    const later = new Date(start.getTime() + 60_000);
    expect(needsSending({ convocationAt: start, convocationSentFor: null })).toBe(true);
    expect(needsSending({ convocationAt: later, convocationSentFor: start })).toBe(true);
    expect(needsSending({ convocationAt: start, convocationSentFor: new Date(start) })).toBe(false);
    expect(needsSending({ convocationAt: null, convocationSentFor: start })).toBe(false);
  });
});
