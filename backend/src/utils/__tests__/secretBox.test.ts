import { hasSecretKey, open, seal } from '../secretBox';

const saved = process.env.ACCESS_ENCRYPTION_KEY;
beforeEach(() => { process.env.ACCESS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); });
afterAll(() => { if (saved === undefined) delete process.env.ACCESS_ENCRYPTION_KEY; else process.env.ACCESS_ENCRYPTION_KEY = saved; });

describe('secretBox', () => {
  it('rend ce qui a été chiffré, jamais deux fois sous la même forme', () => {
    const a = seal('mot de passe é'); const b = seal('mot de passe é');
    expect(a).not.toBe(b);
    expect(a).not.toContain('mot de passe');
    expect(open(a)).toBe('mot de passe é');
  });
  it('refuse un contenu modifié ou une autre clé', () => {
    const parts = seal('4821').split(':');
    parts[3] = Buffer.from('9999').toString('base64');
    expect(() => open(parts.join(':'))).toThrow('ACCESS_SECRET_UNREADABLE');
    const sealed = seal('4821');
    process.env.ACCESS_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString('base64');
    expect(() => open(sealed)).toThrow('ACCESS_SECRET_UNREADABLE');
  });
  it.each([undefined, '', 'trop-court'])('ne chiffre rien sans clé valable (%s)', (v) => {
    if (v === undefined) delete process.env.ACCESS_ENCRYPTION_KEY; else process.env.ACCESS_ENCRYPTION_KEY = v;
    expect(hasSecretKey()).toBe(false);
    expect(() => seal('x')).toThrow('ACCESS_KEY_INVALID');
  });
});
