import type { Sex } from '@prisma/client';
import { sendMail } from '../../email/mailer';
import { operatorContactEmail } from '../../utils/operator';
import { FftRankingService } from './fftRanking.service';
import { publicationFor, monthOf, monthsBefore, daysSince, nextMonth } from './fftCalendar';
import { parseFftRankingPdf } from './pdfRanking';
import { rankingRejection } from './importGuards';

export const FFT_ALERT_AFTER_DAYS = 7;
export const FFT_MAX_PDF_BYTES = 50 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;
/**
 * ⚠️ AUCUNE source par défaut depuis le 2026-12-31 : les fichiers utilisés jusque-là portaient des
 * rangs FAUX (14 490e au lieu de 8 013e, écart sur les 7 joueurs comparés à Ten'Up). Avant d'en
 * brancher une autre (`FFT_RANKING_SOURCE_PAGE` ou `FFT_RANKING_SOURCE_URL`), comparer des RANGS à
 * Ten'Up, pas seulement le nombre de joueurs.
 */
export const hasFftSource = (): boolean => !!(process.env.FFT_RANKING_SOURCE_PAGE || process.env.FFT_RANKING_SOURCE_URL);
const SEXES: Sex[] = ['MALE', 'FEMALE'];

export type RankingLink = { month: string; sex: Sex; url: string };

/**
 * Les PDF annoncés par la page. ⚠️ On ne devine plus l'adresse : septembre 2026 était en
 * « _H-2.pdf », et novembre n'est arrivé qu'en décembre — la mise à jour s'est arrêtée sans bruit.
 * Seuls les liens du même site sont suivis.
 */
export function rankingLinks(html: string, pageUrl: string): RankingLink[] {
  const origin = new URL(pageUrl).origin;
  const out = new Map<string, RankingLink>();
  for (const [, href, month, letter] of html.matchAll(/href=["']([^"']*classement_padel_(\d{4}-\d{2})_([HF])(?:-\d+)?\.pdf)["']/g)) {
    const url = new URL(href, pageUrl);
    if (url.origin !== origin) continue;
    out.set(url.href, { month, sex: letter === 'H' ? 'MALE' : 'FEMALE', url: url.href });
  }
  return [...out.values()];
}

/** `null` = page illisible ou vide : on retombe alors sur les adresses devinées. */
export async function readRankingPage(page = process.env.FFT_RANKING_SOURCE_PAGE): Promise<RankingLink[] | null> {
  if (!page) return null;
  try {
    const res = await fetch(page, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const links = rankingLinks(await res.text(), page);
    return links.length ? links : null;
  } catch {
    return null;
  }
}

/** Repli quand la page ne répond pas. Le dossier est celui du mois de MISE EN LIGNE, qui peut suivre le mois du classement. */
export function sourceUrls(month: string, sex: Sex, base = process.env.FFT_RANKING_SOURCE_URL): string[] {
  if (!base) return [];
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
  /** Le dernier mois dû, d'après le calendrier de publication. */
  month: string;
  /** `loadedMonth` : un mois plus ancien a été rattrapé, le mois dû manque encore. */
  results: { sex: Sex; ok: boolean; reason?: string; url?: string; already?: boolean; loadedMonth?: string }[];
};

type Svc = Pick<FftRankingService, 'completedFor' | 'latestCompleted' | 'importParsed' | 'logFetch' | 'alertAlreadySent' | 'markAlertSent'>;

/**
 * Chargement automatique du classement FFT, chaque jour, tant que le dernier mois publié manque.
 * ⚠️ Aucune fenêtre de jours : la source met parfois un mois à publier. À défaut du mois dû, on
 * prend le plus récent qu'on n'a pas encore. Rien n'est écrit si un contrôle refuse le fichier.
 */
export class FftAutoFetch {
  constructor(
    private svc: Svc = new FftRankingService(),
    private download: (url: string) => Promise<Download> = downloadPdf,
    private mail: typeof sendMail = sendMail,
    private listLinks: () => Promise<RankingLink[] | null> = readRankingPage,
    private hasSource: () => boolean = hasFftSource,
  ) {}

  async run(now = new Date(), opts: { force?: boolean } = {}): Promise<FetchReport> {
    const current = monthOf(now);
    // Avant la date de publication, le mois dû est encore le précédent.
    const published = opts.force || daysSince(publicationFor(current).date, now) >= 0;
    const month = published ? current : monthsBefore(current, 1);
    const pub = publicationFor(month);
    const age = daysSince(pub.date, now);
    // Rien à chercher, et personne à alerter chaque mois : l'écran super-admin dit qu'il manque une source.
    if (!this.hasSource()) return { month, results: SEXES.map((sex) => ({ sex, ok: false, reason: 'NO_SOURCE' })) };

    const results: FetchReport['results'] = [];
    let links: RankingLink[] | null | undefined; // lue une seule fois, et seulement s'il manque un mois
    for (const sex of SEXES) {
      if (await this.svc.completedFor(month, sex)) { results.push({ sex, ok: true, already: true }); continue; }
      const previous = await this.svc.latestCompleted(sex);
      if (links === undefined) links = await this.listLinks();
      const candidates = links
        ? links.filter((l) => l.sex === sex && l.month <= month && (!previous || l.month > previous.month))
          .sort((a, b) => b.month.localeCompare(a.month))
        : sourceUrls(month, sex).map((url) => ({ month, sex, url }));

      let last: FetchReport['results'][number] = { sex, ok: false, reason: 'NOT_PUBLISHED_YET' };
      for (const { month: fileMonth, url } of candidates) {
        const dl = await this.download(url);
        let reason: string | null = dl.ok ? null : dl.reason;
        if (dl.ok) {
          try {
            const parsed = parseFftRankingPdf(dl.buf);
            reason = rankingRejection(parsed, { month: fileMonth, sex: sex as 'MALE' | 'FEMALE', previousTotal: previous?.rowCount ?? null });
            if (!reason) await this.svc.importParsed(parsed, url, null);
          } catch (e) { reason = (e as Error).message || 'PARSE_ERROR'; }
        }
        await this.svc.logFetch({ month: fileMonth, sex, url, ok: !reason, reason: reason ?? undefined });
        if (!reason) {
          last = fileMonth === month ? { sex, ok: true, url } : { sex, ok: false, reason: 'NOT_PUBLISHED_YET', url, loadedMonth: fileMonth };
          break;
        }
        last = { sex, ok: false, reason, url };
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
