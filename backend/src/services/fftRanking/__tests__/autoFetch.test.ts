import { FftAutoFetch as RealFetch, rankingLinks, readRankingPage, sourceUrls, type RankingLink } from '../autoFetch';
import type { ParsedFftRanking } from '../pdfRanking';

jest.mock('../pdfRanking', () => ({ parseFftRankingPdf: jest.fn() }));
import { parseFftRankingPdf } from '../pdfRanking';
const parse = parseFftRankingPdf as jest.Mock;

const row = { rank: 1, lastName: 'A', firstName: 'B', rawName: 'A B', nationality: 'FRA', league: 'X', points: 1, evolution: '=', tournaments: 1 };
const parsed = (sex: 'MALE' | 'FEMALE'): ParsedFftRanking => ({ sex, month: '2026-10', total: 1, exportedAt: '2026-10-08', rows: [row] });

function makeSvc(over: Record<string, jest.Mock> = {}) {
  return {
    completedFor: jest.fn().mockResolvedValue(null),
    latestCompleted: jest.fn().mockResolvedValue(null),
    importParsed: jest.fn().mockResolvedValue({ rowCount: 1 }),
    logFetch: jest.fn().mockResolvedValue(undefined),
    alertAlreadySent: jest.fn().mockResolvedValue(false),
    markAlertSent: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
}
/** Page illisible par défaut : les cas ci-dessous éprouvent le repli sur les adresses devinées. */
const list = jest.fn<Promise<RankingLink[] | null>, []>();
class FftAutoFetch extends RealFetch {
  constructor(svc: any, dl: any, m: any) { super(svc, dl, m, list, () => true); }
}
const ok = jest.fn();
const mail = jest.fn();
const OCT_8 = new Date('2026-10-08T08:00:00Z'); // publication le 6 → J+2
const OCT_14 = new Date('2026-10-14T08:00:00Z'); // J+8

beforeEach(() => {
  jest.clearAllMocks();
  ok.mockResolvedValue({ ok: true, buf: Buffer.from('%PDF') });
  mail.mockResolvedValue(undefined);
  list.mockResolvedValue(null);
  parse.mockImplementation(() => parsed('MALE'));
});

describe('sourceUrls', () => {
  it('essaie le dossier du mois, puis celui du mois suivant', () => {
    expect(sourceUrls('2026-12', 'FEMALE', 'https://x/up')).toEqual([
      'https://x/up/2026/12/classement_padel_2026-12_F.pdf',
      'https://x/up/2027/01/classement_padel_2026-12_F.pdf',
    ]);
  });
});

describe('rankingLinks', () => {
  it('lit les fichiers de la page, suffixes compris, et ignore les autres sites', () => {
    const html = `<a href="/wp-content/uploads/2026/09/classement_padel_2026-09_H-2.pdf">x</a>
      <a href="https://padelmagazine.fr/wp-content/uploads/2026/12/classement_padel_2026-11_F.pdf">y</a>
      <a href="https://ailleurs.fr/classement_padel_2026-12_H.pdf">z</a>`;
    expect(rankingLinks(html, 'https://padelmagazine.fr/classement-padel/')).toEqual([
      { month: '2026-09', sex: 'MALE', url: 'https://padelmagazine.fr/wp-content/uploads/2026/09/classement_padel_2026-09_H-2.pdf' },
      { month: '2026-11', sex: 'FEMALE', url: 'https://padelmagazine.fr/wp-content/uploads/2026/12/classement_padel_2026-11_F.pdf' },
    ]);
  });
});

describe('sans source réglée', () => {
  it('ne cherche rien, n’invente aucune adresse et n’écrit à personne', async () => {
    const svc = makeSvc();
    const r = await new RealFetch(svc as any, ok, mail, list).run(OCT_14);
    expect(r.results.map((x) => x.reason)).toEqual(['NO_SOURCE', 'NO_SOURCE']);
    expect(ok).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    expect(sourceUrls('2026-12', 'MALE')).toEqual([]);
    expect(await readRankingPage()).toBeNull();
  });
});

describe('FftAutoFetch.run', () => {
  beforeAll(() => { process.env.FFT_RANKING_SOURCE_URL = 'https://source.test/up'; });
  afterAll(() => { delete process.env.FFT_RANKING_SOURCE_URL; });
  it('avant la date de publication, ne réclame que le mois précédent', async () => {
    const svc = makeSvc({ completedFor: jest.fn().mockResolvedValue({ id: 'x' }) });
    const r = await new FftAutoFetch(svc as any, ok, mail).run(new Date('2026-10-05T08:00:00Z'));
    expect(r.month).toBe('2026-09');
    expect(ok).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });
  it('continue de chercher après 20 jours tant que le mois manque', async () => {
    await new FftAutoFetch(makeSvc() as any, ok, mail).run(new Date('2026-10-27T08:00:00Z'));
    expect(ok).toHaveBeenCalled();
  });
  it('rattrape novembre, publié seulement en décembre (cas réel)', async () => {
    const url = 'https://padelmagazine.fr/wp-content/uploads/2026/12/classement_padel_2026-11_H.pdf';
    list.mockResolvedValue([
      { month: '2026-11', sex: 'MALE', url }, { month: '2026-10', sex: 'MALE', url: 'https://x/oct.pdf' },
    ]);
    parse.mockImplementation(() => ({ ...parsed('MALE'), month: '2026-11', exportedAt: '2026-12-01' }));
    const svc = makeSvc({ latestCompleted: jest.fn().mockResolvedValue({ month: '2026-10', rowCount: 1 }) });
    const r = await new FftAutoFetch(svc as any, ok, mail).run(new Date('2026-12-29T09:00:00Z'));
    expect(ok.mock.calls).toEqual([[url]]);
    expect(svc.importParsed).toHaveBeenCalledTimes(1);
    expect(r.results[0]).toMatchObject({ ok: false, reason: 'NOT_PUBLISHED_YET', loadedMonth: '2026-11' });
  });
  it('importe chaque sexe manquant et note la tentative', async () => {
    parse.mockImplementationOnce(() => parsed('MALE')).mockImplementationOnce(() => parsed('FEMALE'));
    const svc = makeSvc();
    const r = await new FftAutoFetch(svc as any, ok, mail).run(OCT_8);
    expect(svc.importParsed).toHaveBeenCalledTimes(2);
    expect(r.results.map((x) => x.ok)).toEqual([true, true]);
    expect(svc.logFetch).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-10', sex: 'MALE', ok: true }));
  });
  it('ne retélécharge pas un sexe déjà chargé', async () => {
    const svc = makeSvc({ completedFor: jest.fn().mockResolvedValue({ id: 'x' }) });
    const r = await new FftAutoFetch(svc as any, ok, mail).run(OCT_8);
    expect(ok).not.toHaveBeenCalled();
    expect(r.results.every((x) => x.already)).toBe(true);
  });
  it("n'importe pas un fichier refusé par les contrôles", async () => {
    parse.mockImplementation(() => ({ ...parsed('MALE'), exportedAt: '2026-09-04' }));
    const svc = makeSvc({ completedFor: jest.fn().mockImplementation(async (_m: string, s: string) => (s === 'FEMALE' ? {} : null)) });
    const r = await new FftAutoFetch(svc as any, ok, mail).run(OCT_8);
    expect(svc.importParsed).not.toHaveBeenCalled();
    expect(r.results[0]).toMatchObject({ sex: 'MALE', ok: false, reason: 'EXPORT_DATE_MISMATCH' });
  });
  it("alerte UNE fois quand rien n'est chargé 7 jours après", async () => {
    const down = jest.fn().mockResolvedValue({ ok: false, reason: 'HTTP_404' });
    const svc = makeSvc();
    await new FftAutoFetch(svc as any, down, mail).run(OCT_14);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].text).toContain('HTTP_404');
    expect(svc.markAlertSent).toHaveBeenCalledWith('2026-10');
    const svc2 = makeSvc({ alertAlreadySent: jest.fn().mockResolvedValue(true) });
    await new FftAutoFetch(svc2 as any, down, mail).run(OCT_14);
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("n'alerte pas avant 7 jours", async () => {
    const down = jest.fn().mockResolvedValue({ ok: false, reason: 'HTTP_404' });
    await new FftAutoFetch(makeSvc() as any, down, mail).run(OCT_8);
    expect(mail).not.toHaveBeenCalled();
  });
});
