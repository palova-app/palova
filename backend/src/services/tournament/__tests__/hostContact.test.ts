import { hostContactable } from '../hostContact';

const DEADLINE = new Date('2026-08-01T10:00:00Z');
const BEFORE = new Date('2026-07-31T10:00:00Z');
const AFTER = new Date('2026-08-02T10:00:00Z');

const m = (o: Partial<{ status: string; facet: boolean; policy: string }> = {}) => ({
  status: o.status ?? 'ACTIVE',
  facet: o.facet ?? true,
  policy: (o.policy ?? 'AFTER_DEADLINE') as 'ALWAYS' | 'AFTER_DEADLINE' | 'NEVER',
});

describe('hostContactable', () => {
  it('refuse une adhésion absente', () => {
    expect(hostContactable(null, DEADLINE, AFTER)).toBe(false);
  });

  it('refuse une adhésion non ACTIVE', () => {
    expect(hostContactable(m({ status: 'BLOCKED' }), DEADLINE, AFTER)).toBe(false);
  });

  it('refuse quand la facette est décochée (kill-switch)', () => {
    expect(hostContactable(m({ facet: false }), DEADLINE, AFTER)).toBe(false);
  });

  it('refuse la politique NEVER même après la clôture', () => {
    expect(hostContactable(m({ policy: 'NEVER' }), DEADLINE, AFTER)).toBe(false);
  });

  it('AFTER_DEADLINE : refuse avant la clôture, accepte après', () => {
    expect(hostContactable(m(), DEADLINE, BEFORE)).toBe(false);
    expect(hostContactable(m(), DEADLINE, AFTER)).toBe(true);
  });

  it('ALWAYS accepte avant la clôture', () => {
    expect(hostContactable(m({ policy: 'ALWAYS' }), DEADLINE, BEFORE)).toBe(true);
  });
});
