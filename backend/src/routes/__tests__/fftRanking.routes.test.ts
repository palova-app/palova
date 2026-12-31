import express from 'express';
import request from 'supertest';

const stateFor = jest.fn(), confirm = jest.fn(), reject = jest.fn();
jest.mock('../../services/fftRanking/fftRanking.service', () => ({
  FftRankingService: jest.fn().mockImplementation(() => ({ stateFor, confirm, reject })),
}));
jest.mock('../../middleware/auth', () => ({
  authMiddleware: (req: any, _res: any, next: any) => { req.user = { id: 'p1' }; next(); },
}));

import fftRankingRouter from '../fftRanking';

const app = () => { const a = express(); a.use(express.json()); a.use('/api/fft-ranking', fftRankingRouter); return a; };

beforeEach(() => jest.clearAllMocks());

describe('/api/fft-ranking/me', () => {
  it("rend l'état du joueur connecté", async () => {
    stateFor.mockResolvedValue({ ranking: null, state: { kind: 'NO_IMPORT' } });
    const res = await request(app()).get('/api/fft-ranking/me');
    expect(res.body.state.kind).toBe('NO_IMPORT');
    expect(stateFor).toHaveBeenCalledWith('p1');
  });
  it('confirme au nom du JOUEUR', async () => {
    confirm.mockResolvedValue(undefined);
    const res = await request(app()).post('/api/fft-ranking/me/confirm').send({ league: 'OCCITANIE' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(confirm).toHaveBeenCalledWith('p1', 'OCCITANIE', { userId: 'p1', source: 'PLAYER' }, undefined);
  });
  it('traduit un homonyme en 409', async () => {
    confirm.mockRejectedValueOnce(new Error('FFT_CANDIDATE_AMBIGUOUS'));
    const res = await request(app()).post('/api/fft-ranking/me/confirm').send({ league: 'OCCITANIE' });
    expect(res.status).toBe(409);
  });
  it('refuse une ligue absente', async () => {
    const res = await request(app()).post('/api/fft-ranking/me/reject').send({});
    expect(res.status).toBe(400);
    expect(reject).not.toHaveBeenCalled();
  });
});
