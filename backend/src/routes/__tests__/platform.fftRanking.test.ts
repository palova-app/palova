import express from 'express';
import request from 'supertest';

const beginImport = jest.fn(), appendRows = jest.fn(), completeImport = jest.fn(), status = jest.fn();
const run = jest.fn();
jest.mock('../../services/fftRanking/fftRanking.service', () => ({
  FftRankingService: jest.fn().mockImplementation(() => ({ beginImport, appendRows, completeImport, status })),
  FFT_ROWS_PER_CALL: 500,
}));
jest.mock('../../services/fftRanking/autoFetch', () => ({ FftAutoFetch: jest.fn().mockImplementation(() => ({ run })) }));

import platformRouter from '../platform';

function app() {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => { (req as any).user = { id: 'super' }; next(); });
  a.use('/api/platform', platformRouter);
  return a;
}

describe('routes super-admin du classement FFT', () => {
  it('ouvre un import au nom du super-admin', async () => {
    beginImport.mockResolvedValue({ id: 'imp1' });
    const res = await request(app()).post('/api/platform/fft-rankings/imports')
      .send({ month: '2026-09', sex: 'MALE', total: 3, exportedAt: '2026-09-04', sourceLabel: 'fichier.csv' });
    expect(res.status).toBe(201);
    expect(beginImport).toHaveBeenCalledWith(expect.objectContaining({ byUserId: 'super', total: 3, month: '2026-09' }));
  });
  it('traduit un total faux en 409', async () => {
    completeImport.mockRejectedValue(new Error('FFT_IMPORT_TOTAL_MISMATCH'));
    const res = await request(app()).post('/api/platform/fft-rankings/imports/imp1/complete');
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('FFT_IMPORT_TOTAL_MISMATCH');
  });
  it('traduit un paquet trop gros en 413', async () => {
    appendRows.mockRejectedValue(new Error('FFT_ROWS_TOO_MANY'));
    const res = await request(app()).post('/api/platform/fft-rankings/imports/imp1/rows').send({ rows: [] });
    expect(res.status).toBe(413);
  });
  it('« Aller chercher maintenant » force le chargement', async () => {
    run.mockResolvedValue({ month: '2026-09', results: [] });
    const res = await request(app()).post('/api/platform/fft-rankings/fetch');
    expect(res.status).toBe(200);
    expect(run).toHaveBeenCalledWith(expect.any(Date), { force: true });
  });
});
