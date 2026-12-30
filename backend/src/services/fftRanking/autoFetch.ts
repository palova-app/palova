import type { Sex } from '@prisma/client';
import { sendMail } from '../../email/mailer';
import { operatorContactEmail } from '../../utils/operator';
import { FftRankingService } from './fftRanking.service';
import { publicationFor, monthOf, daysSince, nextMonth } from './fftCalendar';
import { parseFftRankingPdf } from './pdfRanking';
import { rankingRejection } from './importGuards';

export const FFT_FETCH_WINDOW_DAYS = 20;
export const FFT_ALERT_AFTER_DAYS = 7;
export const FFT_MAX_PDF_BYTES = 50 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;
/** ⚠️ Source tierce (Padel Magazine) : réglable sans déployer. Elle tombera avec un accès FFT officiel. */
const DEFAULT_SOURCE = 'https://padelmagazine.fr/wp-content/uploads';
const SEXES: Sex[] = ['MALE', 'FEMALE'];

/** Le dossier est celui du mois de MISE EN LIGNE, qui peut suivre le mois du classement. */
export function sourceUrls(month: string, sex: Sex, base = process.env.FFT_RANKING_SOURCE_URL || DEFAULT_SOURCE): string[] {
  const file = `classement_padel_${month}_${sex === 'MALE' ? 'H' : 'F'}.pdf`;
  return [month, nextMonth(month)].map((folder) => `${base.replace(/\/$/, '')}/${folder.replace('-', '/')}/${file}`);
}

export type Download = { ok: true; buf: Buffer } | { ok: false; reason: string };

export async function downloadPdf(url: string): Promise<Download> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return { ok: false, reason: `HTTP_${res.status}` };
    if (Number(res.headers.get('content-length') ?? 0) > FFT_MAX_PDF_BYTES) return { ok: false, reason: 'TOO_LARGE' };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > FFT_MAX_PDF_BYTES) return { ok: false, reason: 'TOO_LARGE' };
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, reason: 'NOT_A_PDF' };
    return { ok: true, buf };
  } catch (e) {
    return { ok: false, reason: (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' };
  }
}

export type FetchReport = {
  month: string;
  skipped?: 'OUTSIDE_WINDOW';
  results: { sex: Sex; ok: boolean; reason?: string; url?: string; already?: boolean }[];
};

type Svc = Pick<FftRankingService, 'completedFor' | 'latestCompleted' | 'importParsed' | 'logFetch' | 'alertAlreadySent' | 'markAlertSent'>;

/**
 * Chargement automatique du classement FFT : à partir de la date de publication du mois
 * (calendrier officiel) et pendant 20 jours. Rien n'est écrit si un contrôle refuse le fichier.
 */
export class FftAutoFetch {
  constructor(
    private svc: Svc = new FftRankingService(),
    private download: (url: string) => Promise<Download> = downloadPdf,
    private mail: typeof sendMail = sendMail,
  ) {}

  async run(now = new Date(), opts: { force?: boolean } = {}): Promise<FetchReport> {
    const month = monthOf(now);
    const pub = publicationFor(month);
    const age = daysSince(pub.date, now);
    // Avant la publication, aller chercher un fichier qui n'existe pas encore remplirait le journal pour rien.
    if (!opts.force && (age < 0 || age > FFT_FETCH_WINDOW_DAYS)) return { month, skipped: 'OUTSIDE_WINDOW', results: [] };

    const results: FetchReport['results'] = [];
    for (const sex of SEXES) {
      if (await this.svc.completedFor(month, sex)) { results.push({ sex, ok: true, already: true }); continue; }
      const previous = await this.svc.latestCompleted(sex);
      let last: FetchReport['results'][number] = { sex, ok: false, reason: 'NO_SOURCE' };
      for (const url of sourceUrls(month, sex)) {
        const dl = await this.download(url);
        let reason: string | null = dl.ok ? null : dl.reason;
        if (dl.ok) {
          try {
            const parsed = parseFftRankingPdf(dl.buf);
            reason = rankingRejection(parsed, { month, sex: sex as 'MALE' | 'FEMALE', previousTotal: previous?.rowCount ?? null });
            if (!reason) await this.svc.importParsed(parsed, url, null);
          } catch (e) { reason = (e as Error).message || 'PARSE_ERROR'; }
        }
        await this.svc.logFetch({ month, sex, url, ok: !reason, reason: reason ?? undefined });
        last = { sex, ok: !reason, reason: reason ?? undefined, url };
        if (!reason) break;
      }
      results.push(last);
    }

    const missing = results.filter((r) => !r.ok);
    // UN seul email par mois : la tâche retente chaque jour, elle n'écrit pas chaque jour.
    if (missing.length && age >= FFT_ALERT_AFTER_DAYS && !(await this.svc.alertAlreadySent(month))) {
      await this.mail({
        to: process.env.PLATFORM_ALERT_EMAIL || operatorContactEmail(),
        subject: `Classement FFT de ${month} : pas encore chargé`,
        text: [
          `Le classement FFT de ${month} devait sortir le ${pub.date}${pub.official ? '' : ' (date estimée)'} et n'est toujours pas chargé.`,
          ...missing.map((r) => `- ${r.sex === 'MALE' ? 'Hommes' : 'Femmes'} : ${r.reason}${r.url ? ` (${r.url})` : ''}`),
          '', 'Import à la main : /superadmin/classement-fft',
        ].join('\n'),
      });
      await this.svc.markAlertSent(month);
    }
    return { month, results };
  }
}
