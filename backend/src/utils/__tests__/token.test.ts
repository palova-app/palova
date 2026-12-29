import jwt from 'jsonwebtoken';
import { signImpersonationToken } from '../token';

describe('signImpersonationToken', () => {
  it('porte le claim impersonation et une expiration de 30 minutes', () => {
    const token = signImpersonationToken(
      { id: 'u1', email: 'a@x.fr', tokenVersion: 2 },
      { id: 'sess1', targetName: 'Léa Roux', clubSlug: 'arena' },
    );
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as any;
    expect(payload.id).toBe('u1');
    expect(payload.tokenVersion).toBe(2);
    expect(payload.impersonation).toEqual({ sessionId: 'sess1', targetName: 'Léa Roux', clubSlug: 'arena' });
    const ttlSeconds = payload.exp - payload.iat;
    expect(ttlSeconds).toBe(30 * 60);
  });
});
