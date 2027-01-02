import express from 'express';
import request from 'supertest';

const get = jest.fn(), saveRank = jest.fn(), deleteRank = jest.fn(), saveSettings = jest.fn();
jest.mock('../../services/playerRank/playerRank.service', () => ({
  PlayerRankService: jest.fn().mockImplementation(() => ({ get, saveRank, deleteRank, saveSettings })),
}));
jest.mock('../../middleware/auth', () => ({ authMiddleware: (req: any, _res: any, next: any) => { req.user = { id: 'p1' }; next(); } }));

import router from '../mePadel';
const app = () => { const a = express(); a.use(express.json()); a.use('/api/me/padel', router); return a; };
beforeEach(() => jest.clearAllMocks());

it('travaille toujours sur le joueur connecté, jamais sur celui du corps', async () => {
  saveRank.mockResolvedValue({ ok: 1 });
  await request(app()).put('/api/me/padel/ranks').send({ userId: 'autre', month: '2026-12', rank: 5 }).expect(200);
  expect(saveRank.mock.calls[0][0]).toBe('p1');
  deleteRank.mockResolvedValue({});
  await request(app()).delete('/api/me/padel/ranks/2026-12').expect(200);
  expect(deleteRank).toHaveBeenCalledWith('p1', '2026-12');
});
it.each([['RANK_JUMP_UNCONFIRMED', 409], ['RANK_MONTH_UNAVAILABLE', 400], ['VALIDATION_ERROR', 400]])('%s → %i', async (code, status) => {
  saveRank.mockRejectedValue(new Error(code));
  const res = await request(app()).put('/api/me/padel/ranks').send({});
  expect(res.status).toBe(status);
});
