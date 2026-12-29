import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const SECRET = process.env.JWT_SECRET!;

describe('POST /api/impersonation/:sessionId/end', () => {
  it('401 sans token', async () => {
    const res = await request(app).post('/api/impersonation/sess-1/end');
    expect(res.status).toBe(401);
  });

  it('200 quand le jeton appelant porte le sessionId ciblé (auto-fin)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, tokenVersion: 0 } as any);
    prismaMock.impersonationSession.findUnique.mockResolvedValue({
      id: 'sess-1', superAdminId: 'super-1', endedAt: null, expiresAt: new Date(Date.now() + 60_000),
    } as any);
    prismaMock.impersonationSession.updateMany.mockResolvedValue({ count: 1 } as any);
    const token = jwt.sign(
      { id: 'u1', email: 'a@x.fr', tokenVersion: 0, impersonation: { sessionId: 'sess-1', targetName: 'X', clubSlug: 'arena' } },
      SECRET,
    );
    const res = await request(app).post('/api/impersonation/sess-1/end').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(prismaMock.impersonationSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'sess-1', endedAt: null }, data: { endedAt: expect.any(Date) },
    });
  });

  it('200 quand l\'appelant est le super-admin propriétaire de la session (jeton réel)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, tokenVersion: 0 } as any);
    prismaMock.impersonationSession.findUnique.mockResolvedValue({
      id: 'sess-1', superAdminId: 'super-1', endedAt: null, expiresAt: new Date(Date.now() + 60_000),
    } as any);
    prismaMock.impersonationSession.updateMany.mockResolvedValue({ count: 1 } as any);
    const token = jwt.sign({ id: 'super-1', email: 'admin@x.fr', tokenVersion: 0 }, SECRET);
    const res = await request(app).post('/api/impersonation/sess-1/end').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it('403 pour un tiers (ni la session, ni le super-admin propriétaire)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, tokenVersion: 0 } as any);
    prismaMock.impersonationSession.findUnique.mockResolvedValue({
      id: 'sess-1', superAdminId: 'super-1', endedAt: null, expiresAt: new Date(Date.now() + 60_000),
    } as any);
    const token = jwt.sign({ id: 'un-tiers', email: 'x@x.fr', tokenVersion: 0 }, SECRET);
    const res = await request(app).post('/api/impersonation/sess-1/end').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(prismaMock.impersonationSession.updateMany).not.toHaveBeenCalled();
  });

  it('404 si la session n\'existe pas', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, tokenVersion: 0 } as any);
    prismaMock.impersonationSession.findUnique.mockResolvedValue(null as any);
    const token = jwt.sign({ id: 'super-1', email: 'admin@x.fr', tokenVersion: 0 }, SECRET);
    const res = await request(app).post('/api/impersonation/absent/end').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});
