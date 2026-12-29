import fs from 'fs';
import path from 'path';
import { ERROR_STATUS, INTERNAL_ERROR_CODES, statusFor } from '../registry';
import { routeErrorHandler } from '../routeErrorHandler';
import { ADMIN_ERROR_STATUS } from '../statusTables/admin';
import { RESERVATIONS_ERROR_STATUS } from '../statusTables/reservations';
import { errorHandler } from '../../observability/errorHandler';

jest.mock('../../observability/reportError', () => ({ reportError: jest.fn() }));
import { reportError } from '../../observability/reportError';

const SRC = path.resolve(__dirname, '../..');

/** Tous les `new Error('CODE')` du code de production (tests et mocks exclus). */
function thrownCodes(): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        if (name !== '__tests__' && name !== '__mocks__') walk(p);
      } else if (name.endsWith('.ts')) {
        const text = fs.readFileSync(p, 'utf8');
        for (const m of text.matchAll(/new Error\(\s*['"`]([A-Z][A-Z0-9_]{2,})['"`]\s*\)/g)) {
          if (!found.has(m[1])) found.set(m[1], path.relative(SRC, p));
        }
      }
    }
  };
  walk(SRC);
  return found;
}

function fakeRes() {
  const res = { statusCode: 0, body: undefined as unknown, status: jest.fn(), json: jest.fn() };
  res.status.mockImplementation((s: number) => { res.statusCode = s; return res; });
  res.json.mockImplementation((b: unknown) => { res.body = b; return res; });
  return res;
}

describe('registre des erreurs', () => {
  it("chaque code levé dans src/ a un statut HTTP (sinon l'utilisateur lit « Erreur interne »)", () => {
    const codes = thrownCodes();
    // Garde non vacante : le scan trouve bien les codes.
    expect(codes.size).toBeGreaterThan(200);
    const missing = [...codes]
      .filter(([code]) => !ERROR_STATUS[code] && !INTERNAL_ERROR_CODES.has(code))
      .map(([code, file]) => `${code} (${file})`);
    expect(missing).toEqual([]);
  });

  it("aucun code interne n'a de statut public", () => {
    for (const code of INTERNAL_ERROR_CODES) expect(ERROR_STATUS[code]).toBeUndefined();
  });

  it('la table du routeur passe avant le registre (statuts en conflit conservés)', () => {
    expect(statusFor('CGV_NOT_ACCEPTED', RESERVATIONS_ERROR_STATUS)).toBe(402);
    expect(statusFor('STRIPE_NOT_CONFIGURED', ADMIN_ERROR_STATUS)).toBe(422);
    expect(statusFor('CGV_NOT_ACCEPTED')).toBe(400);
  });

  it('les codes jamais traduits auparavant ont un statut', () => {
    expect(statusFor('SUBSCRIPTION_CAP_REACHED', RESERVATIONS_ERROR_STATUS)).toBe(409);
    expect(statusFor('SUBSCRIPTION_NOT_APPLICABLE', RESERVATIONS_ERROR_STATUS)).toBe(409);
  });
});

describe('routeErrorHandler', () => {
  it('rend le code avec son statut, et `subject` quand il existe', () => {
    const res = fakeRes();
    const next = jest.fn();
    const err = Object.assign(new Error('SEX_REQUIRED'), { subject: 'partner' });
    routeErrorHandler({ SEX_REQUIRED: 422 })(err, res as never, next);
    expect(res.statusCode).toBe(422);
    expect(res.body).toEqual({ error: 'SEX_REQUIRED', subject: 'partner' });
    expect(next).not.toHaveBeenCalled();
  });

  it('retombe sur le registre pour un code absent de sa table', () => {
    const res = fakeRes();
    routeErrorHandler({})(new Error('MATCH_NOT_PENDING'), res as never, jest.fn());
    expect(res.statusCode).toBe(409);
  });

  it("passe la main pour une erreur inattendue", () => {
    const next = jest.fn();
    const err = new Error('boum inattendu');
    routeErrorHandler({})(err, fakeRes() as never, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});

describe('gestionnaire terminal', () => {
  const req = { originalUrl: '/x', method: 'GET' };

  it('un code connu du registre devient un 4xx, sans remontée à GlitchTip', () => {
    const res = fakeRes();
    errorHandler(new Error('PLAYER_NOT_FOUND'), req as never, res as never, jest.fn());
    expect(res.statusCode).toBe(404);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('une vraie exception reste un 500 remonté', () => {
    const res = fakeRes();
    errorHandler(new Error('connexion perdue'), req as never, res as never, jest.fn());
    expect(res.statusCode).toBe(500);
    expect(reportError).toHaveBeenCalled();
  });
});
