import { readFileSync } from 'fs';
import { join } from 'path';
import { PARTICIPATION_ASK_DAYS, participationOpen } from '../../../lib/tournament/participation';

const now = new Date('2026-12-10T12:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();

it('s’ouvre le jour du premier mail (constante du serveur)', () => {
  const src = readFileSync(join(__dirname, '../../../../backend/src/jobs/reminders.job.ts'), 'utf8');
  expect(src).toContain(`key: 'J-6' as const, leadMin: ${PARTICIPATION_ASK_DAYS} * 1440`);
});

it.each([
  ['trop tôt', { startTime: inDays(7) }, false],
  ['dans la fenêtre', { startTime: inDays(5) }, true],
  ['question coupée', { startTime: inDays(5), ask: false }, false],
  ['question coupée, mais déjà répondu', { startTime: inDays(5), ask: false, answer: 'CONFIRMED' as const }, true],
  ['commencé', { startTime: inDays(-1), answer: 'CONFIRMED' as const }, false],
])('%s', (_n, o, expected) => expect(participationOpen({ now, ...o })).toBe(expected));
