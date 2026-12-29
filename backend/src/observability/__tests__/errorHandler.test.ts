jest.mock('../reportError');
import { reportError } from '../reportError';
import { errorHandler } from '../errorHandler';
import type { Request, Response, NextFunction } from 'express';

describe('errorHandler', () => {
  beforeEach(() => (reportError as jest.Mock).mockClear());

  it('capture avec le contexte requête puis répond 500', () => {
    const req = { originalUrl: '/api/x', method: 'POST', user: { id: 'u1' } } as unknown as Request;
    const json = jest.fn();
    const status = jest.fn(() => ({ json })) as unknown as Response['status'];
    const res = { status } as unknown as Response;
    const err = new Error('boom');

    errorHandler(err, req, res, (() => {}) as NextFunction);

    expect(reportError).toHaveBeenCalledWith(err, {
      source: 'express', route: '/api/x', method: 'POST', userId: 'u1',
    });
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ error: 'Erreur interne du serveur' });
  });

  function call(err: Error) {
    const req = { originalUrl: '/api/x', method: 'POST' } as unknown as Request;
    const json = jest.fn();
    const status = jest.fn(() => ({ json })) as unknown as Response['status'];
    errorHandler(err, req, { status } as unknown as Response, (() => {}) as NextFunction);
    return { status, json };
  }

  it('JSON cassé (body-parser) : 400, sans remontée', () => {
    const err = Object.assign(new SyntaxError("Bad escaped character in JSON at position 586"),
      { status: 400, type: 'entity.parse.failed' });
    const { status, json } = call(err);
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({ error: 'Requête mal formée' });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('corps trop gros (body-parser) : 413, sans remontée', () => {
    const err = Object.assign(new Error('request entity too large'), { status: 413, type: 'entity.too.large' });
    const { status } = call(err);
    expect(status).toHaveBeenCalledWith(413);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('une erreur avec un status 4xx mais sans type reste une vraie erreur (500 + remontée)', () => {
    const err = Object.assign(new Error('boom'), { status: 400 });
    const { status } = call(err);
    expect(status).toHaveBeenCalledWith(500);
    expect(reportError).toHaveBeenCalled();
  });
});
