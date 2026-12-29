import { cronOnce } from './cronLock';
import { FftAutoFetch } from '../services/fftRanking/autoFetch';

/** Inférieur à la période (24 h), supérieur à la durée (deux PDF de 17 Mo + 136 000 lignes). */
export const FFT_JOB_TTL_SECONDS = 1800;

/** Chaque jour à 10 h : ne fait réellement quelque chose que dans les 20 jours suivant la publication. */
export function startFftRankingJob(): void {
  cronOnce('fft-ranking', FFT_JOB_TTL_SECONDS, '0 10 * * *', () => new FftAutoFetch().run(), { timezone: 'Europe/Paris' });
}
