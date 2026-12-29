import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

// Uploads dans un tmpdir jetable (même patron que matchCard.service.test.ts) — évite
// d'aggraver le flake d'isolation connu d'icon.routes (cache disque partagé + sharp).
jest.mock('../../../utils/uploads', () => {
  const fsm = require('fs') as typeof import('fs');
  const osm = require('os') as typeof import('os');
  const pathm = require('path') as typeof import('path');
  const UPLOADS_DIR = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'palova-agendacards-'));
  const dirs = { UPLOADS_DIR, OGCARDS_DIR: pathm.join(UPLOADS_DIR, 'ogcards') };
  for (const d of Object.values(dirs)) fsm.mkdirSync(d, { recursive: true });
  return { ...dirs, ensureUploadDirs: () => {} };
});

jest.mock('../../tournament/tournament.service', () => {
  const getById = jest.fn();
  return { TournamentService: jest.fn().mockImplementation(() => ({ getById })) };
});
jest.mock('../../event/event.service', () => {
  const getById = jest.fn();
  return { EventService: jest.fn().mockImplementation(() => ({ getById })) };
});

import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { OGCARDS_DIR } from '../../../utils/uploads';
import { TournamentService } from '../../tournament/tournament.service';
import { EventService } from '../../event/event.service';
import { agendaCardService, fallbackCardPath, buildAgendaCardSvg, CardClub, AgendaCardModel } from '../agendaCard.service';

const getTournament = (new (TournamentService as unknown as new () => { getById: jest.Mock })()).getById;
const getEvent = (new (EventService as unknown as new () => { getById: jest.Mock })()).getById;

const clubStub = { slug: 'demo', name: 'Padel Arena', status: 'ACTIVE', sitePublished: true, timezone: 'Europe/Paris', accentColor: '#096aca' };

const tournamentStub = {
  id: 't1', name: 'Open de printemps', category: 'P100', gender: 'MIXED',
  startTime: '2026-09-12T07:00:00.000Z', endTime: '2026-09-12T17:00:00.000Z',
  registrationDeadline: '2026-09-10T21:59:00.000Z',
  maxTeams: 16, confirmedCount: 12, status: 'PUBLISHED', cardVersion: 'abc123def456',
};

describe('AgendaCardService — tournoi', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.club.findUnique.mockResolvedValue(clubStub as never);
    getTournament.mockResolvedValue(tournamentStub);
    for (const f of fs.readdirSync(OGCARDS_DIR)) fs.unlinkSync(path.join(OGCARDS_DIR, f));
  });

  it('rend un PNG 1200×630 nommé t-<id>-<cardVersion>.png', async () => {
    const p = await agendaCardService.getTournamentCardPath('demo', 't1');
    expect(path.basename(p)).toBe('t-t1-abc123def456.png');
    expect(path.dirname(p)).toBe(OGCARDS_DIR);
    const meta = await sharp(p).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('hit de cache : le fichier existant est servi sans re-rendu', async () => {
    const cached = path.join(OGCARDS_DIR, 't-t1-abc123def456.png');
    fs.writeFileSync(cached, 'SENTINEL');
    expect(await agendaCardService.getTournamentCardPath('demo', 't1')).toBe(cached);
    expect(fs.readFileSync(cached, 'utf8')).toBe('SENTINEL'); // pas réécrit
  });

  it('purge les anciens états du même tournoi, jamais ceux des parties ni des events', async () => {
    fs.writeFileSync(path.join(OGCARDS_DIR, 't-t1-oldhash00000.png'), 'old');
    fs.writeFileSync(path.join(OGCARDS_DIR, 't-t2-otherhash000.png'), 'other');
    fs.writeFileSync(path.join(OGCARDS_DIR, 'e-t1-eventhash000.png'), 'event');
    fs.writeFileSync(path.join(OGCARDS_DIR, 't1-matchhash0000.png'), 'match');
    await agendaCardService.getTournamentCardPath('demo', 't1');
    expect(fs.existsSync(path.join(OGCARDS_DIR, 't-t1-oldhash00000.png'))).toBe(false);
    expect(fs.existsSync(path.join(OGCARDS_DIR, 't-t2-otherhash000.png'))).toBe(true);
    expect(fs.existsSync(path.join(OGCARDS_DIR, 'e-t1-eventhash000.png'))).toBe(true);
    expect(fs.existsSync(path.join(OGCARDS_DIR, 't1-matchhash0000.png'))).toBe(true);
  });

  it('capacité illimitée (maxTeams null) : rend sans pastille de places, sans erreur', async () => {
    getTournament.mockResolvedValue({ ...tournamentStub, maxTeams: null, cardVersion: 'nocap1234567' });
    const meta = await sharp(await agendaCardService.getTournamentCardPath('demo', 't1')).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('tournoi annulé : rend une carte (bandeau Annulé), pas un repli', async () => {
    getTournament.mockResolvedValue({ ...tournamentStub, status: 'CANCELLED', cardVersion: 'cancel123456' });
    const p = await agendaCardService.getTournamentCardPath('demo', 't1');
    expect(path.basename(p)).toBe('t-t1-cancel123456.png');
    expect((await sharp(p).metadata()).height).toBe(630);
  });

  it('nom très long : rend sans erreur (clamp 2 lignes)', async () => {
    getTournament.mockResolvedValue({
      ...tournamentStub, cardVersion: 'longname1234',
      name: 'Grand Open International de Padel de la Ville de Toulouse et de sa Région Occitanie',
    });
    const meta = await sharp(await agendaCardService.getTournamentCardPath('demo', 't1')).metadata();
    expect(meta.width).toBe(1200);
  });

  it('tournoi introuvable ou DRAFT → PNG de repli (jamais de throw)', async () => {
    getTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_FOUND'));
    await expect(agendaCardService.getTournamentCardPath('demo', 'nope')).resolves.toBe(fallbackCardPath());
  });

  it('club inconnu ou suspendu → PNG de repli', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as never);
    await expect(agendaCardService.getTournamentCardPath('ghost', 't1')).resolves.toBe(fallbackCardPath());
    prismaMock.club.findUnique.mockResolvedValue({ ...clubStub, status: 'SUSPENDED' } as never);
    await expect(agendaCardService.getTournamentCardPath('demo', 't1')).resolves.toBe(fallbackCardPath());
  });

  // Un club en préparation ne diffuse rien : pas d'aperçu WhatsApp d'un tournoi de son site.
  it('club non publié → PNG de repli', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...clubStub, sitePublished: false } as never);
    await expect(agendaCardService.getTournamentCardPath('demo', 't1')).resolves.toBe(fallbackCardPath());
  });

  it('id non sûr pour un nom de fichier → repli sans requête', async () => {
    await expect(agendaCardService.getTournamentCardPath('demo', '../../etc/passwd')).resolves.toBe(fallbackCardPath());
    expect(prismaMock.club.findUnique).not.toHaveBeenCalled();
  });
});

const eventStub = {
  id: 'e1', name: 'Mêlée du vendredi', kind: 'MELEE',
  startTime: '2026-09-05T17:00:00.000Z', endTime: '2026-09-05T20:00:00.000Z',
  registrationDeadline: '2026-09-05T12:00:00.000Z',
  capacity: 12, confirmedCount: 8, status: 'PUBLISHED', cardVersion: 'evt123456789',
};

describe('AgendaCardService — event', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.club.findUnique.mockResolvedValue(clubStub as never);
    getEvent.mockResolvedValue(eventStub);
    for (const f of fs.readdirSync(OGCARDS_DIR)) fs.unlinkSync(path.join(OGCARDS_DIR, f));
  });

  it('rend un PNG 1200×630 nommé e-<id>-<cardVersion>.png', async () => {
    const p = await agendaCardService.getEventCardPath('demo', 'e1');
    expect(path.basename(p)).toBe('e-e1-evt123456789.png');
    const meta = await sharp(p).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('event sans heure de fin : rend sans erreur', async () => {
    getEvent.mockResolvedValue({ ...eventStub, endTime: null, cardVersion: 'noend1234567' });
    const meta = await sharp(await agendaCardService.getEventCardPath('demo', 'e1')).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('event introuvable ou DRAFT → PNG de repli', async () => {
    getEvent.mockRejectedValue(new Error('EVENT_NOT_FOUND'));
    await expect(agendaCardService.getEventCardPath('demo', 'nope')).resolves.toBe(fallbackCardPath());
  });
});

describe('buildAgendaCardSvg — zone de remplissage', () => {
  const club: CardClub = { slug: 'demo', name: 'Padel Arena', timezone: 'Europe/Paris', accentColor: '#096aca' };
  const model = (over: Partial<AgendaCardModel> = {}): AgendaCardModel => ({
    id: 't1',
    name: 'Open de printemps',
    startTime: '2026-09-12T07:00:00.000Z',
    endTime: '2026-09-12T17:00:00.000Z',
    registrationDeadline: '2099-09-10T21:59:00.000Z', // très loin : inscriptions ouvertes
    confirmedCount: 12,
    capacity: 16,
    chips: ['P100', 'Mixte'],
    cancelled: false,
    cardVersion: 'abc123def456',
    unit: 'binôme',
    ...over,
  });

  it('affiche l’avancement, l’échéance et une barre remplie au prorata', () => {
    const svg = buildAgendaCardSvg(model(), club);
    expect(svg).toContain('12 binômes sur 16');
    expect(svg).toContain('clôture');
    expect(svg).toContain('#096aca'); // la barre est dans l'accent du club
  });

  it('emploie le mot de l’unité : un event compte des participants', () => {
    expect(buildAgendaCardSvg(model({ unit: 'participant' }), club)).toContain('12 participants sur 16');
  });

  it('capacité illimitée : pas de barre, une ligne qui compte les inscrits', () => {
    const svg = buildAgendaCardSvg(model({ capacity: null }), club);
    expect(svg).toContain('12 binômes inscrits');
    expect(svg).not.toContain('sur null');
  });

  it('capacité nulle : traitée comme illimitée, aucune division par zéro', () => {
    const svg = buildAgendaCardSvg(model({ capacity: 0 }), club);
    expect(svg).toContain('12 binômes inscrits');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });

  it('sur-effectif (promotion depuis la liste d’attente) : la barre est plafonnée', () => {
    const svg = buildAgendaCardSvg(model({ confirmedCount: 20, capacity: 16 }), club);
    // barW = CARD_W - PAD*2 = 1200 - 112 = 1088, et le ratio est plafonné à 1.
    // ⚠️ Ne PAS comparer à 1200 : le fond de carte fait déjà cette largeur, l'assertion
    // passerait alors même si la barre débordait.
    expect(svg).toContain('width="1088" height="28"');
    expect(svg).not.toMatch(/width="1[1-9]\d\d" height="28"/);
  });

  it('inscriptions closes : la barre reste, l’échéance devient le message de clôture', () => {
    const svg = buildAgendaCardSvg(model({ registrationDeadline: '2020-01-01T00:00:00.000Z' }), club);
    expect(svg).toContain('Inscriptions closes');
    expect(svg).toContain('12 binômes sur 16');
  });

  it('annulé : l’aplat corail est conservé, ni barre ni échéance', () => {
    const svg = buildAgendaCardSvg(model({ cancelled: true }), club);
    expect(svg).toContain('Annulé');
    expect(svg).toContain('#ff7a4d');
    expect(svg).not.toContain('12 binômes sur 16');
  });

  it('la pastille de places du haut est conservée : urgence et avancement coexistent', () => {
    // La spec les garde toutes les deux — l'une dit l'urgence, l'autre l'avancement.
    const svg = buildAgendaCardSvg(model(), club);
    expect(svg).toContain('Plus que 4 places'); // cardPlacesLabel(12, 16)
    expect(svg).toContain('12 binômes sur 16');
  });
});
