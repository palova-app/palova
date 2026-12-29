import 'dotenv/config';
import '../../__mocks__/prisma';
import jwt from 'jsonwebtoken';

jest.mock('../authCache', () => ({ getAuthIdentity: jest.fn() }));
import { getAuthIdentity } from '../authCache';

// `authMiddleware.ts` fait `new ImpersonationService()` UNE fois, à l'import du module.
// Les mocks doivent donc être partagés (déclarés hors de la factory) : un `new
// ImpersonationService()` dans un test créerait sinon un DEUXIÈME objet avec ses propres
// jest.fn(), sans rapport avec l'instance que le middleware a déjà capturée en closure.
const mockIsActive = jest.fn();
const mockLogAction = jest.fn().mockResolvedValue(undefined);
jest.mock('../../services/platform/impersonation.service', () => ({
  ImpersonationService: jest.fn().mockImplementation(() => ({
    isActive: mockIsActive,
    logAction: mockLogAction,
  })),
}));

import { authMiddleware, requestToken, streamToken, optionalAuth } from '../auth';

function makeReqRes(token: string) {
  const req: any = { headers: { authorization: `Bearer ${token}` }, method: 'GET', originalUrl: '/api/me', body: {} };
  const finishHandlers: Array<() => void> = [];
  const res: any = {
    statusCode: 200,
    status: jest.fn(function (this: any, code: number) { this.statusCode = code; return this; }),
    json: jest.fn(),
    on: jest.fn((event: string, cb: () => void) => { if (event === 'finish') finishHandlers.push(cb); }),
    __triggerFinish: () => finishHandlers.forEach((h) => h()),
  };
  return { req, res, next: jest.fn() };
}

describe('authMiddleware — sessions d\'impersonation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getAuthIdentity as jest.Mock).mockResolvedValue({ deleted: false, tokenVersion: 0 });
  });

  it('sans claim impersonation : comportement inchangé (pose req.user, next appelé)', async () => {
    const token = jwt.sign({ id: 'u1', email: 'a@x.fr', tokenVersion: 0 }, process.env.JWT_SECRET!);
    const { req, res, next } = makeReqRes(token);
    await authMiddleware(req, res, next);
    expect(req.user).toEqual({ id: 'u1', email: 'a@x.fr' });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('session active : pose req.impersonation et journalise à la fin de la requête', async () => {
    mockIsActive.mockResolvedValue({ id: 'sess-1' });

    const token = jwt.sign(
      { id: 'u1', email: 'a@x.fr', tokenVersion: 0, impersonation: { sessionId: 'sess-1', targetName: 'Léa', clubSlug: 'arena' } },
      process.env.JWT_SECRET!,
    );
    const { req, res, next } = makeReqRes(token);
    req.body = { name: 'x' };
    await authMiddleware(req, res, next);

    expect(req.impersonation).toEqual({ sessionId: 'sess-1' });
    expect(next).toHaveBeenCalled();
    res.statusCode = 200;
    res.__triggerFinish();
    expect(mockLogAction).toHaveBeenCalledWith('sess-1', {
      method: 'GET', path: '/api/me', statusCode: 200, body: { name: 'x' },
    });
  });

  it('session terminée/expirée : 401 IMPERSONATION_ENDED, next jamais appelé', async () => {
    mockIsActive.mockResolvedValue(null);

    const token = jwt.sign(
      { id: 'u1', email: 'a@x.fr', tokenVersion: 0, impersonation: { sessionId: 'sess-1', targetName: 'Léa', clubSlug: 'arena' } },
      process.env.JWT_SECRET!,
    );
    const { req, res, next } = makeReqRes(token);
    await authMiddleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'IMPERSONATION_ENDED' });
    expect(next).not.toHaveBeenCalled();
  });
});

function reqWith(headers: Record<string, string>, query: Record<string, string> = {}) {
  return { headers, query, method: 'GET', originalUrl: '/api/me', body: {} } as any;
}
function resStub() {
  return {
    statusCode: 200,
    status: jest.fn(function (this: any, code: number) { this.statusCode = code; return this; }),
    json: jest.fn(),
    on: jest.fn(),
  } as any;
}

describe('requestToken / streamToken', () => {
  it('Bearer passe avant le cookie', () => {
    expect(requestToken(reqWith({ authorization: 'Bearer AAA', cookie: 'pv_session=BBB' }))).toBe('AAA');
  });
  it('cookie pv_session sans Bearer', () => {
    expect(requestToken(reqWith({ cookie: 'x=1; pv_session=BBB' }))).toBe('BBB');
  });
  it('rien', () => { expect(requestToken(reqWith({}))).toBeNull(); });
  it('flux : ?token= prioritaire (transition), sinon cookie', () => {
    expect(streamToken(reqWith({ cookie: 'pv_session=BBB' }, { token: 'QQQ' }))).toBe('QQQ');
    expect(streamToken(reqWith({ cookie: 'pv_session=BBB' }))).toBe('BBB');
    expect(streamToken(reqWith({}))).toBe('');
  });
});

describe('authMiddleware — cookie de session', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getAuthIdentity as jest.Mock).mockResolvedValue({ deleted: false, tokenVersion: 0 });
  });

  it('accepte un jeton valide dans pv_session', async () => {
    const token = jwt.sign({ id: 'u9', email: 'c@x.fr', tokenVersion: 0 }, process.env.JWT_SECRET!);
    const req = reqWith({ cookie: `pv_session=${token}` });
    const res = resStub(); const next = jest.fn();
    await authMiddleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({ id: 'u9', email: 'c@x.fr' });
  });

  it('refuse un cookie révoqué (tokenVersion)', async () => {
    (getAuthIdentity as jest.Mock).mockResolvedValue({ deleted: false, tokenVersion: 3 });
    const token = jwt.sign({ id: 'u9', email: 'c@x.fr', tokenVersion: 0 }, process.env.JWT_SECRET!);
    const res = resStub(); const next = jest.fn();
    await authMiddleware(reqWith({ cookie: `pv_session=${token}` }), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('401 Token manquant sans Bearer ni cookie', async () => {
    const res = resStub();
    await authMiddleware(reqWith({}), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Token manquant' });
  });

  it('optionalAuth lit aussi le cookie', async () => {
    const token = jwt.sign({ id: 'u9', email: 'c@x.fr', tokenVersion: 0 }, process.env.JWT_SECRET!);
    const req = reqWith({ cookie: `pv_session=${token}` });
    await optionalAuth(req, resStub(), jest.fn());
    expect(req.user).toEqual({ id: 'u9', email: 'c@x.fr' });
  });
});
