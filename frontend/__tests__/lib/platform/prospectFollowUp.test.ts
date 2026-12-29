import fs from 'fs';
import path from 'path';
import { FOLLOW_UP_AFTER_DAYS, followUpDue, followUpDueAt } from '@/lib/platform/prospectFollowUp';

const DAY = 24 * 3600 * 1000;
const NOW = new Date('2026-09-05T10:00:00Z').getTime();
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

describe('followUpDue', () => {
  it('ouvre la relance à partir du délai, pas avant', () => {
    expect(followUpDue(iso(FOLLOW_UP_AFTER_DAYS - 1), NOW)).toBe(false);
    expect(followUpDue(iso(FOLLOW_UP_AFTER_DAYS), NOW)).toBe(true);
    expect(followUpDue(iso(FOLLOW_UP_AFTER_DAYS + 30), NOW)).toBe(true);
  });

  // ⚠️ Même réponse que le serveur : sans date d'envoi, on ne peut pas dire que le délai est
  // passé — donc on ne relance pas.
  it('refuse sans date d’envoi, ou sur une date illisible', () => {
    expect(followUpDue(null, NOW)).toBe(false);
    expect(followUpDue('pas-une-date', NOW)).toBe(false);
    expect(followUpDueAt(null)).toBeNull();
  });

  it('dit à partir de quand la relance s’ouvre', () => {
    expect(followUpDueAt(iso(0))).toBe(NOW + FOLLOW_UP_AFTER_DAYS * DAY);
  });
});

// ⚠️ Le serveur est seul juge (`FOLLOW_UP_TOO_EARLY`) : ce miroir ne fait qu'éviter d'offrir un
// bouton qui sera refusé. Il doit donc porter EXACTEMENT le même délai — sinon l'écran promet
// une relance que le serveur refuse, ou en cache une qu'il accepterait.
describe('alignement avec la règle backend', () => {
  it('porte le même délai que `campaign.service.ts`', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'prospect', 'campaign.service.ts'),
      'utf8',
    );
    const m = src.match(/export const FOLLOW_UP_AFTER_DAYS = (\d+)/);
    expect(m).not.toBeNull();
    expect(Number((m as RegExpMatchArray)[1])).toBe(FOLLOW_UP_AFTER_DAYS);
  });
});
