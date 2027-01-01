import type { Sex } from '@prisma/client';
import { monthOf } from './fftCalendar';

const SEXES: Sex[] = ['MALE', 'FEMALE'];

export type FetchReport = {
  month: string;
  started?: boolean;
  results: { sex: Sex; ok: boolean; reason?: string; url?: string; already?: boolean; loadedMonth?: string }[];
};

/**
 * Chargement automatique du classement : aucune source n'est fournie avec Palova.
 * Le classement s'importe en CSV dans /superadmin/classement-fft. Pour brancher votre propre
 * source, c'est ici : lisez le classement, puis enregistrez-le avec `FftRankingService.importParsed`.
 */
export class FftAutoFetch {
  runsInBackground(): boolean { return false; }

  async run(now = new Date(), _opts: { force?: boolean } = {}): Promise<FetchReport> {
    return { month: monthOf(now), results: SEXES.map((sex) => ({ sex, ok: false, reason: 'NO_SOURCE' })) };
  }
}
