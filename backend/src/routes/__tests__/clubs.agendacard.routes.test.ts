import '../../__mocks__/prisma';
import request from 'supertest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// PNG 1×1 réel : on teste la plomberie HTTP (statut, en-têtes), pas le rendu.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-agendacard-'));
const PNG_PATH = path.join(TMP, 'card.png');
fs.writeFileSync(PNG_PATH, Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
));

jest.mock('../../services/cards/agendaCard.service', () => {
  const getTournamentCardPath = jest.fn();
  const getEventCardPath = jest.fn();
  return {
    AgendaCardService: jest.fn(),
    agendaCardService: { getTournamentCardPath, getEventCardPath },
    fallbackCardPath: jest.fn(),
  };
});

import app from '../../app';
import { agendaCardService } from '../../services/cards/agendaCard.service';

const getTournamentCardPath = agendaCardService.getTournamentCardPath as jest.Mock;
const getEventCardPath = agendaCardService.getEventCardPath as jest.Mock;

describe('GET /api/clubs/:slug/{tournaments,events}/:id/card.png', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getTournamentCardPath.mockResolvedValue(PNG_PATH);
    getEventCardPath.mockResolvedValue(PNG_PATH);
  });

  it('tournoi : 200 image/png public (sans token), Cache-Control court', async () => {
    const res = await request(app).get('/api/clubs/demo/tournaments/t1/card.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(getTournamentCardPath).toHaveBeenCalledWith('demo', 't1');
  });

  it('event : 200 image/png public (sans token)', async () => {
    const res = await request(app).get('/api/clubs/demo/events/e1/card.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(getEventCardPath).toHaveBeenCalledWith('demo', 'e1');
  });

  it('accepte le paramètre de cache-busting ?v= (ignoré côté serveur)', async () => {
    const res = await request(app).get('/api/clubs/demo/tournaments/t1/card.png?v=abc123def456');
    expect(res.status).toBe(200);
    expect(getTournamentCardPath).toHaveBeenCalledWith('demo', 't1');
  });

  it('le service renvoie le repli (id inconnu) → toujours 200 PNG', async () => {
    // Les deux getters ne throw jamais : ils renvoient déjà le chemin du repli.
    const res = await request(app).get('/api/clubs/demo/events/inconnu/card.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
  });
});
