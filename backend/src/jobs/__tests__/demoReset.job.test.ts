import { runDemoReset } from '../demoReset.job';

jest.mock('../../services/prospectDemo/reset', () => ({
  listDemoClubIds: jest.fn(async () => ['club-1', 'club-2', 'club-3']),
  resetDemoClub: jest.fn(async () => undefined),
}));
jest.mock('../../observability/reportError', () => ({ reportError: jest.fn() }));

const { listDemoClubIds, resetDemoClub } = jest.requireMock('../../services/prospectDemo/reset') as {
  listDemoClubIds: jest.Mock; resetDemoClub: jest.Mock;
};
const { reportError } = jest.requireMock('../../observability/reportError') as { reportError: jest.Mock };

const ORIGINAL = { ...process.env };

beforeEach(() => {
  resetDemoClub.mockReset().mockResolvedValue(undefined);
  listDemoClubIds.mockClear();
  reportError.mockClear();
  process.env.DEMO_PASSWORD = 'staff-motdepasse';
});

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('runDemoReset', () => {
  it('remet à neuf toutes les démonstrations connues', async () => {
    expect(await runDemoReset()).toBe(3);
    expect(resetDemoClub).toHaveBeenCalledTimes(3);
  });

  it('continue quand une démonstration échoue', async () => {
    // ⚠️ Le décor d'un club ne doit pas dépendre de la santé de celui d'à côté : une passe qui
    // s'arrête au premier échec laisse toutes les démonstrations suivantes sales, en silence.
    resetDemoClub
      .mockRejectedValueOnce(new Error('boum'))
      .mockResolvedValue(undefined);
    expect(await runDemoReset()).toBe(2);
    expect(resetDemoClub).toHaveBeenCalledTimes(3);
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('ne fait rien, sans lever, quand DEMO_PASSWORD manque', async () => {
    // Un environnement sans démonstration (préprod fraîche) ne doit pas voir une tâche de nuit
    // échouer toutes les nuits dans ses journaux.
    delete process.env.DEMO_PASSWORD;
    expect(await runDemoReset()).toBe(0);
    expect(resetDemoClub).not.toHaveBeenCalled();
  });
});
