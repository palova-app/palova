import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
jest.mock('../../../email/mailer', () => ({ sendMail: jest.fn().mockResolvedValue(undefined) }));
const { sendMail } = require('../../../email/mailer') as { sendMail: jest.Mock };
import { ProspectService } from '../prospect.service';

const service = new ProspectService();

/** Une ligne de prospect telle que `recordHumanVisit` la lit, complétée au besoin. */
const row = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'Padel Altitude', city: 'Toulouse',
  humanVisitCount: 0, firstHumanVisitAt: null, lastHumanVisitAt: null,
  sentAt: null, followUpAt: null, contactName: null, contactPhone: null,
  ...over,
});

/** Laisse tourner le tir-et-oublie de l'alerte avant d'observer le mailer. */
const flush = () => new Promise((r) => setImmediate(r));

describe('ProspectService.importRows', () => {
  beforeEach(() => jest.clearAllMocks());

  // ⚠️ Renversement du 2026-09-05 (décision d'Emil) : une adresse GRAND PUBLIC n'est plus
  // écartée. C'est l'adresse que beaucoup de clubs publient comme adresse de contact —
  // l'écarter revenait à renoncer à une grande part de la liste. Seule l'adresse ILLISIBLE
  // reste écartée, et ce n'est pas un jugement : elle rebondirait.
  it('crée toutes les adresses lisibles en TO_SEND, gmail compris', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([] as never);
    prismaMock.prospectClub.createMany.mockResolvedValue({ count: 2 } as never);

    const res = await service.importRows([
      { name: 'Padel Altitude', email: 'contact@padel-altitude.fr', city: 'Toulouse' },
      { name: 'Padel Chez Jean', email: 'jean@gmail.com', city: 'Albi' },
    ], 'liste-53');

    expect(res).toEqual({ created: 2, excluded: 0, duplicates: 0 });
    const rows = prismaMock.prospectClub.createMany.mock.calls[0]![0]!.data as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.email === 'contact@padel-altitude.fr')!.status).toBe('TO_SEND');
    expect(rows.find((r) => r.email === 'jean@gmail.com')!.status).toBe('TO_SEND');
    expect(rows.every((r) => typeof r.code === 'string' && (r.code as string).length === 6)).toBe(true);
    expect(rows.every((r) => r.source === 'liste-53')).toBe(true);
  });

  // ⚠️ L'illisible est CRÉÉE en EXCLUDED, jamais jetée en silence : Emil doit pouvoir la voir
  // dans l'écran, corriger l'adresse et la remettre en file.
  it('écarte l’adresse illisible, et elle seule', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([] as never);
    prismaMock.prospectClub.createMany.mockResolvedValue({ count: 3 } as never);

    const res = await service.importRows([
      { name: 'Sans arobase', email: 'pas-une-adresse' },
      { name: 'Domaine sans point', email: 'jean@localhost' },
      { name: 'Padel du Lac', email: 'contact@padel-du-lac.fr' },
    ], 'liste-53');

    expect(res.excluded).toBe(2);
    const rows = prismaMock.prospectClub.createMany.mock.calls[0]![0]!.data as Array<Record<string, unknown>>;
    expect(rows.find((r) => r.email === 'pas-une-adresse')!.status).toBe('EXCLUDED');
    expect(rows.find((r) => r.email === 'jean@localhost')!.status).toBe('EXCLUDED');
    expect(rows.find((r) => r.email === 'contact@padel-du-lac.fr')!.status).toBe('TO_SEND');
  });

  it('ignore une adresse déjà en base et une adresse en double dans le lot', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([{ email: 'deja@club.fr' }] as never);
    prismaMock.prospectClub.createMany.mockResolvedValue({ count: 1 } as never);

    const res = await service.importRows([
      { name: 'A', email: 'deja@club.fr' },
      { name: 'B', email: 'neuf@club.fr' },
      { name: 'B bis', email: 'NEUF@club.fr' },
    ], 'x');

    expect(res).toEqual({ created: 1, excluded: 0, duplicates: 2 });
  });

  it('reprend les colonnes du carnet quand le fichier les porte, et s’en passe sinon', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([] as never);
    prismaMock.prospectClub.createMany.mockResolvedValue({ count: 2 } as never);

    await service.importRows([
      { name: 'Avec contact', email: 'a@club.fr', contactName: ' Marc Dubois ', contactPhone: '05 61 00 00 00' },
      { name: 'Sans contact', email: 'b@club.fr' },
    ], 'x');

    const rows = prismaMock.prospectClub.createMany.mock.calls[0]![0]!.data as Array<Record<string, unknown>>;
    expect(rows[0].contactName).toBe('Marc Dubois');
    expect(rows[0].contactPhone).toBe('05 61 00 00 00');
    expect(rows[1].contactName).toBeNull();
  });
});

describe('ProspectService.recordVisit', () => {
  beforeEach(() => jest.clearAllMocks());

  it('code inconnu → null, aucune écriture', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    expect(await service.recordVisit('K7M2QX')).toBeNull();
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it('code mal formé → null sans même interroger la base', async () => {
    expect(await service.recordVisit('zzz')).toBeNull();
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });

  it('première visite : pose firstVisitAt ET lastVisitAt, incrémente', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    expect(await service.recordVisit(' k7m2qx ')).toEqual({ prospectId: 'p1', demoSlug: null });
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.visitCount).toEqual({ increment: 1 });
    expect(arg.data.firstVisitAt).toBeInstanceOf(Date);
    expect(arg.data.lastVisitAt).toBeInstanceOf(Date);
  });

  it('rend le slug de la démo préparée pour ce club', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null, demoClubId: 'c1' } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'demo-padel-du-lac' } as never);
    expect(await service.recordVisit('K7M2QX')).toEqual({ prospectId: 'p1', demoSlug: 'demo-padel-du-lac' });
  });

  it('visite suivante : ne réécrit PAS firstVisitAt', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: new Date('2026-08-01') } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    await service.recordVisit('K7M2QX');
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.firstVisitAt).toBeUndefined();
  });

  it('garde le user-agent du clic — c’est lui qui trahit un scanner de messagerie', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    await service.recordVisit('K7M2QX', 'Mozilla/5.0 (compatible; Barracuda Link Protect)');
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.lastUserAgent).toBe('Mozilla/5.0 (compatible; Barracuda Link Protect)');
  });

  it('tronque un user-agent démesuré au lieu de le refuser', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    await service.recordVisit('K7M2QX', 'A'.repeat(900));
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect((arg.data.lastUserAgent as string).length).toBe(300);
  });

  it('sans user-agent : n’écrase pas celui déjà enregistré', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', firstVisitAt: null } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);

    await service.recordVisit('K7M2QX');
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.lastUserAgent).toBeUndefined();
  });
});

describe('ProspectService.recordHumanVisit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.user.findMany.mockResolvedValue([{ email: 'super@palova.fr' }] as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
  });

  it('première fois : pose firstHumanVisitAt — la date qui dit qu’un HUMAIN a ouvert', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(row() as never);

    expect(await service.recordHumanVisit('p1')).toBe(true);
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.humanVisitCount).toEqual({ increment: 1 });
    expect(arg.data.firstHumanVisitAt).toBeInstanceOf(Date);
    expect(arg.data.lastHumanVisitAt).toBeInstanceOf(Date);
  });

  it('fois suivantes : ne réécrit PAS firstHumanVisitAt', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      row({ humanVisitCount: 1, firstHumanVisitAt: new Date('2026-08-20') }) as never,
    );

    await service.recordHumanVisit('p1');
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.firstHumanVisitAt).toBeUndefined();
  });

  it('prospect inconnu → false, aucune écriture', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    expect(await service.recordHumanVisit('fantome')).toBe(false);
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it('id vide → false sans même interroger la base', async () => {
    expect(await service.recordHumanVisit('')).toBe(false);
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });

  // ⚠️ Le cœur de l'alerte : elle suit la BASCULE du verdict, jamais le premier battement.
  // Reproduit les données réelles du 01/09/2026, où trois scanners auraient crié au loup.
  describe('l’alerte aux super-admins', () => {
    const SEND = new Date('2026-09-01T12:26:30Z');
    const jitter = (s: number) => new Date(SEND.getTime() + s * 1000);

    // ⚠️ Le rétablissement appartient au CYCLE, pas au corps du test : un `it` qui échoue avant
    // son `useRealTimers()` ferait fuir les faux timers sur tout le reste du fichier.
    afterEach(() => jest.useRealTimers());

    it('un scanner (1 page, 65 s après la relance) n’alerte PERSONNE', async () => {
      jest.useFakeTimers().setSystemTime(jitter(65));
      prismaMock.prospectClub.findUnique.mockResolvedValue(
        row({ humanVisitCount: 0, followUpAt: SEND }) as never,
      );

      await service.recordHumanVisit('p1');
      jest.useRealTimers();
      await flush();
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('la 3ᵉ page du même prospect alerte, une seule fois', async () => {
      jest.useFakeTimers().setSystemTime(jitter(80));
      prismaMock.prospectClub.findUnique.mockResolvedValue(
        row({
          humanVisitCount: 2, followUpAt: SEND,
          firstHumanVisitAt: jitter(65), lastHumanVisitAt: jitter(70),
          contactPhone: '05 61 00 00 00',
        }) as never,
      );

      await service.recordHumanVisit('p1');
      jest.useRealTimers();
      await flush();
      expect(sendMail).toHaveBeenCalledTimes(1);
      const mail = sendMail.mock.calls[0][0] as { to: string; subject: string; text: string };
      expect(mail.to).toBe('super@palova.fr');
      expect(mail.subject).toContain('Padel Altitude');
      expect(mail.text).toContain('05 61 00 00 00');
    });

    it('la 4ᵉ page n’alerte plus : le verdict était déjà acquis', async () => {
      jest.useFakeTimers().setSystemTime(jitter(90));
      prismaMock.prospectClub.findUnique.mockResolvedValue(
        row({
          humanVisitCount: 3, followUpAt: SEND,
          firstHumanVisitAt: jitter(65), lastHumanVisitAt: jitter(80),
        }) as never,
      );

      await service.recordHumanVisit('p1');
      jest.useRealTimers();
      await flush();
      expect(sendMail).not.toHaveBeenCalled();
    });

    // ⚠️ `POST /api/invite/seen` doit répondre 204 quoi qu'il arrive : un mailer en panne ne
    // doit pas faire échouer le battement d'un visiteur.
    it('un envoi qui échoue ne fait pas échouer la visite', async () => {
      sendMail.mockRejectedValueOnce(new Error('SMTP mort'));
      prismaMock.prospectClub.findUnique.mockResolvedValue(
        row({ humanVisitCount: 5 }) as never,
      );

      await expect(service.recordHumanVisit('p1')).resolves.toBe(true);
      await flush();
    });

    it('aucun super-admin en base → rien n’est composé, pas d’erreur', async () => {
      prismaMock.user.findMany.mockResolvedValue([] as never);
      prismaMock.prospectClub.findUnique.mockResolvedValue(row({ humanVisitCount: 5 }) as never);

      await expect(service.recordHumanVisit('p1')).resolves.toBe(true);
      await flush();
      expect(sendMail).not.toHaveBeenCalled();
    });
  });
});

describe('ProspectService.setCard', () => {
  beforeEach(() => jest.clearAllMocks());

  it('écrit les quatre champs du carnet d’un coup', async () => {
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    await service.setCard('p1', {
      contactName: '  Marc Dubois ', contactPhone: '05 61 00 00 00',
      callbackAt: '2026-09-10T09:00:00.000Z', note: 'Rappeler le mardi',
    });
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.contactName).toBe('Marc Dubois');
    expect(arg.data.callbackAt).toBeInstanceOf(Date);
    expect(arg.data.note).toBe('Rappeler le mardi');
  });

  // ⚠️ Sans cette distinction, ouvrir la fiche pour corriger un numéro effacerait la note.
  it('un champ ABSENT n’est pas touché, un champ vide EFFACE', async () => {
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    await service.setCard('p1', { contactPhone: '' });
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data).toEqual({ contactPhone: null });
    expect(arg.data.note).toBeUndefined();
  });

  it('une date illisible est refusée, jamais ignorée en silence', async () => {
    await expect(service.setCard('p1', { callbackAt: 'mardi prochain' }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it('vider le rappel est un geste valide', async () => {
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    await service.setCard('p1', { callbackAt: null });
    const arg = prismaMock.prospectClub.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data).toEqual({ callbackAt: null });
  });
});

describe('ProspectService.unsubscribe', () => {
  it('passe le prospect en UNSUBSCRIBED, idempotent', async () => {
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
    await service.unsubscribe('p1');
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { status: 'UNSUBSCRIBED' },
    });
  });
});

describe('ProspectService.list', () => {
  beforeEach(() => jest.clearAllMocks());

  it('joint le slug de la démonstration préparée', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([
      { id: 'p1', name: 'Padel du Lac', demoClubId: 'club-1' },
      { id: 'p2', name: 'Sans démo', demoClubId: null },
    ] as never);
    prismaMock.club.findMany.mockResolvedValue([{ id: 'club-1', slug: 'demo-padel-du-lac' }] as never);

    const out = await service.list();
    expect(out[0].demoSlug).toBe('demo-padel-du-lac');
    expect(out[1].demoSlug).toBeNull();
  });

  it('ne fait AUCUNE requête club quand personne n’a de démo', async () => {
    // ⚠️ Un findUnique par ligne ferait un N+1 sur plusieurs centaines de prospects.
    prismaMock.prospectClub.findMany.mockResolvedValue([{ id: 'p1', demoClubId: null }] as never);
    await service.list();
    expect(prismaMock.club.findMany).not.toHaveBeenCalled();
  });

  it('rend null si le club référencé a disparu, sans lever', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([{ id: 'p1', demoClubId: 'club-efface' }] as never);
    prismaMock.club.findMany.mockResolvedValue([] as never);
    expect((await service.list())[0].demoSlug).toBeNull();
  });

  // ⚠️ Le verdict est SERVI, jamais recalculé côté client : l'écran et l'alerte doivent lire
  // le même juge. Les deux lignes sont celles de la prod du 04/09/2026.
  it('sert `realVisit` : un scanner à deux battements ne compte pas, une vraie visite oui', async () => {
    prismaMock.prospectClub.findMany.mockResolvedValue([
      {
        id: 'modele', demoClubId: null, humanVisitCount: 2,
        firstHumanVisitAt: new Date('2026-09-01T12:27:36Z'),
        lastHumanVisitAt: new Date('2026-09-01T12:27:36Z'),
        sentAt: new Date('2026-08-20T09:25:00Z'), followUpAt: new Date('2026-09-01T12:26:31Z'),
      },
      {
        id: 'erables', demoClubId: null, humanVisitCount: 31,
        firstHumanVisitAt: new Date('2026-09-01T11:26:28Z'),
        lastHumanVisitAt: new Date('2026-09-04T15:23:56Z'),
        sentAt: new Date('2026-08-19T09:50:00Z'), followUpAt: null,
      },
    ] as never);

    const out = await service.list();
    expect(out[0].realVisit).toBe(false);
    expect(out[1].realVisit).toBe(true);
  });
});

describe('ProspectService.registerInbound', () => {
  beforeEach(() => jest.clearAllMocks());

  it('nouvelle adresse → créée en INBOUND, source réseau, nom = club', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    prismaMock.prospectClub.create.mockResolvedValue({ id: 'n1' } as never);

    const id = await service.registerInbound({ email: ' Gerant@Club.FR ', club: 'TC Exemple', via: 'linkedin' });

    expect(id).toBe('n1');
    const data = prismaMock.prospectClub.create.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data).toMatchObject({ email: 'gerant@club.fr', name: 'TC Exemple', status: 'INBOUND', source: 'reseaux-linkedin' });
    expect(typeof data.code).toBe('string');
  });

  it('sans nom de club → le nom est l’adresse', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    prismaMock.prospectClub.create.mockResolvedValue({ id: 'n2' } as never);
    await service.registerInbound({ email: 'a@b.fr' });
    expect((prismaMock.prospectClub.create.mock.calls[0]![0]!.data as { name: string }).name).toBe('a@b.fr');
  });

  it.each(['TO_SEND', 'SENT'])('déjà démarché (%s) → passe en INBOUND, plus aucune lettre', async (status) => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', status } as never);
    prismaMock.prospectClub.update.mockResolvedValue({ id: 'p1' } as never);
    expect(await service.registerInbound({ email: 'x@club.fr' })).toBe('p1');
    expect(prismaMock.prospectClub.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'INBOUND' } });
    expect(prismaMock.prospectClub.create).not.toHaveBeenCalled();
  });

  it.each(['UNSUBSCRIBED', 'BOUNCED', 'REPLIED', 'EXCLUDED', 'INBOUND'])('%s → entre, mais son statut ne bouge pas', async (status) => {
    prismaMock.prospectClub.findUnique.mockResolvedValue({ id: 'p1', status } as never);
    expect(await service.registerInbound({ email: 'x@club.fr' })).toBe('p1');
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
  });

  it.each(['', 'pas-une-adresse', 'a@b'])('adresse illisible « %s » → INVALID_EMAIL, rien d’écrit', async (email) => {
    await expect(service.registerInbound({ email })).rejects.toThrow('INVALID_EMAIL');
    expect(prismaMock.prospectClub.create).not.toHaveBeenCalled();
  });
});
