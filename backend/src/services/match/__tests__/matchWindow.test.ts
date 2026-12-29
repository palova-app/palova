import { RECORD_WINDOW_DAYS } from '../matchWindow';

describe('RECORD_WINDOW_DAYS', () => {
  it('vaut 7 jours — la fenêtre que filtre listToRecord', () => {
    expect(RECORD_WINDOW_DAYS).toBe(7);
  });
});
