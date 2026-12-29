const cronOnce = jest.fn();
jest.mock('../cronLock', () => ({ cronOnce: (...a: unknown[]) => cronOnce(...a) }));
const run = jest.fn();
jest.mock('../../services/fftRanking/autoFetch', () => ({ FftAutoFetch: jest.fn().mockImplementation(() => ({ run })) }));

import fs from 'fs';
import path from 'path';
import { startFftRankingJob, FFT_JOB_TTL_SECONDS } from '../fftRanking.job';

describe('tâche du classement FFT', () => {
  it('passe par cronOnce, chaque jour à 10 h heure de Paris', () => {
    startFftRankingJob();
    expect(cronOnce).toHaveBeenCalledWith('fft-ranking', FFT_JOB_TTL_SECONDS, '0 10 * * *', expect.any(Function), { timezone: 'Europe/Paris' });
    (cronOnce.mock.calls[0][3] as () => void)();
    expect(run).toHaveBeenCalled();
  });
  it('garde un verrou plus court que la période (24 h)', () => {
    expect(FFT_JOB_TTL_SECONDS).toBeLessThan(24 * 3600);
  });
  it('est démarrée au lancement du serveur', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', '..', 'app.ts'), 'utf8');
    expect(app).toMatch(/startFftRankingJob\(\);/);
  });
});
