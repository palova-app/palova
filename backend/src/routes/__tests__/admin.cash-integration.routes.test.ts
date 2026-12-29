import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { CashSessionService } from '../../services/caisse/cashSession.service';
import { PackageService } from '../../services/caisse/package.service';

const token = jwt.sign({ id: 'actor', email: 'synthetic@example.invalid' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
const base = '/api/clubs/club-test/admin';
const auth = { Authorization: `Bearer ${token}` };
const role = (role: string) => prismaMock.clubMember.findUnique.mockResolvedValue({ role } as never);
afterEach(() => jest.restoreAllMocks());

it('refuse une réouverture au staff avant toute écriture', async () => {
  role('STAFF');
  const reopen = jest.spyOn(CashSessionService.prototype, 'reopen');
  expect((await request(app).post(base + '/cash-session/reopen').set(auth).send({ date: '2026-10-18' })).status).toBe(403);
  expect(reopen).not.toHaveBeenCalled();
});
it('la réouverture admin enregistre l’acteur authentifié, la note et la version', async () => {
  role('ADMIN');
  const reopen = jest.spyOn(CashSessionService.prototype, 'reopen').mockResolvedValue({ open: true } as never);
  const result = await request(app).post(base + '/cash-session/reopen').set(auth).send({ date: '2026-10-18', note: 'Correction', expectedVersion: 2, userId: 'impostor' });
  expect(result.status).toBe(200);
  expect(reopen).toHaveBeenCalledWith('club-test', '2026-10-18', 'actor', 'Correction', 2);
});
it('rend un conflit de version sous la forme HTTP 409', async () => {
  role('STAFF');
  jest.spyOn(CashSessionService.prototype, 'close').mockRejectedValue(new Error('CASH_SESSION_CHANGED'));
  const result = await request(app).post(base + '/cash-session/close').set(auth).send({ date: '2026-10-18', countedCashCents: 1, expectedVersion: 2 });
  expect(result.status).toBe(409); expect(result.body.error).toBe('CASH_SESSION_CHANGED');
});
it('l’historique du club est accessible au staff avec pagination', async () => {
  role('STAFF');
  const history = jest.spyOn(CashSessionService.prototype, 'history').mockResolvedValue({ items: [], nextCursor: null });
  const result = await request(app).get(base + '/cash-session/history?date=2026-10-18&cursor=12&limit=5').set(auth);
  expect(result.status).toBe(200);
  expect(history).toHaveBeenCalledWith('club-test', '2026-10-18', '12', 5);
});
it('ajoute une route de tickets paginée sans modifier le tableau historique', async () => {
  role('STAFF');
  jest.spyOn(PackageService.prototype, 'vouchersPage').mockResolvedValue({ items: [], nextCursor: null });
  jest.spyOn(PackageService.prototype, 'listVouchers').mockResolvedValue([]);
  expect((await request(app).get(base + '/caisse/vouchers/page').set(auth)).body).toEqual({ items: [], nextCursor: null });
  expect((await request(app).get(base + '/caisse/vouchers').set(auth)).body).toEqual([]);
});
