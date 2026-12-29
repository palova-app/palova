import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { ReservationService } from '../../services/reservation/reservation.service';
import { ClubService } from '../../services/club/club.service';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = jwt.sign({ id: 'admin-1', email: 'a@x.fr' }, SECRET, { expiresIn: '1h' });
const url = '/api/clubs/club-demo/admin/reservations';
const body = { resourceId: 'court-1', date: '2026-06-15', startTime: '18:00', endTime: '19:00', type: 'EVENT', title: 'Maintenance' };

const asMember = (role = 'OWNER') => prismaMock.clubMember.findUnique.mockResolvedValue({ role } as any);
// ⚠️ La création lit les terrains en LOT (`resource.findMany`) depuis qu'elle est
// multi-terrains, et chaque terrain retenu repasse ensuite par `findUnique` dans la pose
// unitaire. Les deux doivent répondre.
const okResource = (clubId = 'club-demo') => {
  prismaMock.resource.findUnique.mockResolvedValue({ clubId, club: { timezone: 'Europe/Paris' } } as any);
  prismaMock.resource.findMany.mockResolvedValue([
    { id: 'court-1', clubId, club: { timezone: 'Europe/Paris' } },
    { id: 'r1', clubId, club: { timezone: 'Europe/Paris' } },
  ] as any);
  // Personne n'occupe le créneau : c'est la lecture groupée des occupants.
  prismaMock.reservation.findMany.mockResolvedValue([] as any);
};
// La création rend la forme ENRICHIE (comme ses méthodes sœurs) : elle relit la réservation
// juste après le commit, pour que la page encaisse sur `dueAmount` sans recharger la grille.
const okReload = (id = 'r-new') => prismaMock.reservation.findUnique.mockResolvedValue({
  id, resourceId: 'court-1', type: 'COURT', totalPrice: '0', priceSet: false,
  startTime: new Date(), endTime: new Date(),
  resource: { id: 'court-1', name: 'Court 1', price: '20', offPeakPrice: null, clubId: 'club-demo', club: { offPeakHours: null, timezone: 'Europe/Paris' } },
  user: null, payments: [], participants: [],
} as any);

describe('POST /api/clubs/:clubId/admin/reservations', () => {
  it('201 crée un événement', async () => {
    asMember(); okResource();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);
    okReload();
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(201);
    // ⚠️ UNE seule forme de réponse, mono comme multi : `{ created, skipped }`. Deux formes
    // selon le nombre de terrains seraient un piège pour le prochain appelant.
    expect(res.body.created.map((r: { id: string }) => r.id)).toEqual(['r-new']);
    expect(res.body.skipped).toEqual([]);
  });

  it('pose le créneau sur TOUS les terrains cochés, et rend un seul compte rendu', async () => {
    asMember(); okResource();
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'court-1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } },
      { id: 'court-2', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } },
    ] as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateReservation')
      .mockImplementation(async (p) => ({ id: `r-${p.resourceId}` } as never));

    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ ...body, resourceId: undefined, resourceIds: ['court-1', 'court-2'] });

    expect(res.status).toBe(201);
    expect(res.body.created.map((r: { id: string }) => r.id)).toEqual(['r-court-1', 'r-court-2']);
    spy.mockRestore();
  });

  it('400 sans aucun terrain', async () => {
    asMember();
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ ...body, resourceId: undefined, resourceIds: [] });
    expect(res.status).toBe(400);
  });

  it('400 MULTI_COURT_NO_PLAYERS : plusieurs terrains et un titulaire', async () => {
    asMember(); okResource();
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'court-1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } },
      { id: 'court-2', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } },
    ] as any);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
      .send({ ...body, resourceId: undefined, resourceIds: ['court-1', 'court-2'], holder: 'u1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('MULTI_COURT_NO_PLAYERS');
  });

  it('cree un INVITE au vol (nom + telephone, sans email) et le pose en titulaire', async () => {
    asMember(); okResource(); okReload();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    prismaMock.reservation.create.mockResolvedValue({ id: 'r-new', resourceId: 'court-1', startTime: new Date(), endTime: new Date() } as any);
    const spy = jest.spyOn(ClubService.prototype, 'createMember')
      .mockResolvedValue({ userId: 'u-guest', existed: false, tempPassword: null, member: {} } as any);
    const spyCreate = jest.spyOn(ReservationService.prototype, 'adminCreateReservation')
      .mockResolvedValue({ id: 'r-new' } as any);

    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send({
      ...body, type: 'COURT',
      holder: { newMember: { firstName: 'Camille', lastName: 'Roux', phone: '0612345678' } },
    });

    expect(res.status).toBe(201);
    expect(spy).toHaveBeenCalledWith('club-demo', expect.objectContaining({ phone: '0612345678' }));
    expect(spyCreate).toHaveBeenCalledWith(expect.objectContaining({ memberUserId: 'u-guest' }));
    spy.mockRestore();
    spyCreate.mockRestore();
  });

  it('403 si l utilisateur n est pas membre du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(403);
  });

  it('400 si type invalide', async () => {
    asMember();
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send({ ...body, type: 'XXX' });
    expect(res.status).toBe(400);
  });

  it('403 CLUB_MISMATCH si la ressource est d un autre club', async () => {
    asMember();
    okResource('autre');
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('CLUB_MISMATCH');
  });

  // ⚠️ Garde du trou fermé le 2026-09-13 : une course dont l'occupant a disparu entre-temps ne
  // remplit pas `skipped`. Avec une condition portant sur « il y a des sautés », le geste
  // repartait en 201 sans avoir rien posé NI rien dit — le pire des deux mondes.
  it('409 même quand la course ne laisse personne à nommer', async () => {
    asMember(); okResource();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.reservation.count.mockResolvedValue(1 as any); // la transaction refuse
    prismaMock.reservation.findMany.mockResolvedValue([] as any); // mais plus personne à lire
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SLOT_NOT_AVAILABLE');
  });

  it('409 si le créneau est déjà pris', async () => {
    asMember(); okResource();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.reservation.count.mockResolvedValue(1 as any);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SLOT_NOT_AVAILABLE');
  });

  it('forwarde lessonParams à adminCreateReservation', async () => {
    asMember(); okResource();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateReservation').mockResolvedValue({ id: 'res1' } as any);
    await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .send({
        resourceId: 'r1', date: '2026-09-01', startTime: '18:00', endTime: '19:00', type: 'COACHING',
        lessonParams: { coachId: 'c1', capacity: 1, lessonKind: 'INDIVIDUAL', allowSelfEnroll: false },
      });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      lessonParams: expect.objectContaining({ coachId: 'c1', capacity: 1, lessonKind: 'INDIVIDUAL' }),
    }));
    spy.mockRestore();
  });
});

describe('PATCH /api/clubs/:clubId/admin/reservations/:id/member', () => {
  const murl = `${url}/res-1/member`;

  it('200 affecte un membre actif', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'club-demo' } } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
    prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', userId: 'user-1' } as any);
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`).send({ memberUserId: 'user-1' });
    expect(res.status).toBe(200);
    // La route renvoie la réservation enrichie (loadClubReservation) — pas la ligne brute.
    expect(res.body.id).toBe('res-1');
  });

  it('400 si memberUserId manquant', async () => {
    asMember();
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(400);
  });

  it('404 MEMBER_NOT_FOUND si le joueur n\'est pas membre', async () => {
    asMember();
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'club-demo' } } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`).send({ memberUserId: 'user-1' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('MEMBER_NOT_FOUND');
  });

  it('200 crée le membre à la volée (newMember) puis l\'affecte — un seul aller-retour client', async () => {
    asMember();
    prismaMock.user.findFirst.mockResolvedValue(null as any);           // pas de compte existant sur cet email
    prismaMock.user.create.mockResolvedValue({ id: 'user-new' } as any);
    prismaMock.clubMembership.create.mockResolvedValue({} as any);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'club-demo' } } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
    prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', userId: 'user-new' } as any);
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`)
      .send({ newMember: { firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr' } });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('res-1');
    expect(res.body.createdMember).toMatchObject({ userId: 'user-new', tempPassword: expect.any(String), existed: false });
    expect(prismaMock.user.create).toHaveBeenCalledTimes(1);
    // la réservation est bien affectée au userId fraîchement créé, pas à un id fourni par le client
    expect(prismaMock.reservation.update).toHaveBeenCalledWith(expect.objectContaining({ data: { userId: 'user-new' } }));
  });

  // ⚠️ C'est CE chemin qu'emprunte la Caisse pour créer un joueur au comptoir. Le sexe relayé
  // seulement par `POST /members/create` serait perdu ici en silence — le joueur naîtrait
  // `sex: null` et se verrait refuser l'entrée d'une partie Féminine ou Mixte (`SEX_REQUIRED`).
  it('200 le sexe de `newMember` est RELAYÉ au compte créé', async () => {
    asMember();
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'user-new' } as any);
    prismaMock.clubMembership.create.mockResolvedValue({} as any);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'club-demo' } } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
    prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', userId: 'user-new' } as any);
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`)
      .send({ newMember: { firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr', sex: 'FEMALE' } });
    expect(res.status).toBe(200);
    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.sex).toBe('FEMALE');
  });

  // Une valeur hors enum ne doit pas faire échouer la création (le comptoir perdrait son joueur) :
  // elle est simplement ignorée — le sexe se rattrape dans la fiche membre.
  it('200 un sexe illisible est ignoré, pas fatal', async () => {
    asMember();
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    prismaMock.user.create.mockResolvedValue({ id: 'user-new' } as any);
    prismaMock.clubMembership.create.mockResolvedValue({} as any);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'res-1', resource: { clubId: 'club-demo' } } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'mb-1', status: 'ACTIVE' } as any);
    prismaMock.reservation.update.mockResolvedValue({ id: 'res-1', userId: 'user-new' } as any);
    const res = await request(app).patch(murl).set('Authorization', `Bearer ${token}`)
      .send({ newMember: { firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr', sex: 'AUTRE' } });
    expect(res.status).toBe(200);
    expect((prismaMock.user.create as jest.Mock).mock.calls[0][0].data.sex).toBeNull();
  });
});

describe('PATCH /api/clubs/:clubId/admin/reservations/:id/schedule', () => {
  const surl = `${url}/res-1/schedule`;
  const scheduleBody = { resourceId: 'court-2', date: '2026-06-16', startTime: '18:00', endTime: '19:30' };

  it('200 déplace la réservation', async () => {
    asMember();
    const spy = jest.spyOn(ReservationService.prototype, 'adminRescheduleReservation')
      .mockResolvedValue({ id: 'res-1', resourceId: 'court-2' } as any);
    const res = await request(app).patch(surl).set('Authorization', `Bearer ${token}`).send(scheduleBody);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('res-1');
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      clubId: 'club-demo', reservationId: 'res-1', resourceId: 'court-2', date: '2026-06-16', startTime: '18:00', endTime: '19:30',
    }));
    spy.mockRestore();
  });

  it('400 si resourceId manquant', async () => {
    asMember();
    const res = await request(app).patch(surl).set('Authorization', `Bearer ${token}`).send({ ...scheduleBody, resourceId: undefined });
    expect(res.status).toBe(400);
  });

  it('409 SLOT_NOT_AVAILABLE si le créneau cible est pris', async () => {
    asMember();
    jest.spyOn(ReservationService.prototype, 'adminRescheduleReservation').mockRejectedValue(new Error('SLOT_NOT_AVAILABLE'));
    const res = await request(app).patch(surl).set('Authorization', `Bearer ${token}`).send(scheduleBody);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SLOT_NOT_AVAILABLE');
  });

  it('403 si l utilisateur n est pas membre du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).patch(surl).set('Authorization', `Bearer ${token}`).send(scheduleBody);
    expect(res.status).toBe(403);
  });
});

describe('POST /api/clubs/:clubId/admin/reservations/auto-apply-subscriptions', () => {
  const aurl = `${url}/auto-apply-subscriptions`;

  it('200 balaye le jour donné et renvoie le nombre appliqué', async () => {
    asMember();
    const spy = jest.spyOn(ReservationService.prototype, 'autoApplySubscriptionCoverage')
      .mockResolvedValue({ applied: 2 });
    const res = await request(app).post(aurl).set('Authorization', `Bearer ${token}`).send({ date: '2026-07-12' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ applied: 2 });
    expect(spy).toHaveBeenCalledWith('club-demo', '2026-07-12');
    spy.mockRestore();
  });

  it('sans date : appelle le service avec undefined', async () => {
    asMember();
    const spy = jest.spyOn(ReservationService.prototype, 'autoApplySubscriptionCoverage')
      .mockResolvedValue({ applied: 0 });
    const res = await request(app).post(aurl).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('club-demo', undefined);
    spy.mockRestore();
  });

  it('403 si l utilisateur n est pas membre du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post(aurl).set('Authorization', `Bearer ${token}`).send({ date: '2026-07-12' });
    expect(res.status).toBe(403);
  });
});

describe('POST /api/clubs/:clubId/admin/reservations — ouvrir les places', () => {
  afterEach(() => jest.restoreAllMocks());

  // Le service est seul juge : la route relaie, elle ne revalide rien. Ce qui compte ici,
  // c'est que le bloc arrive ENTIER — un champ perdu au relais serait muet.
  it('relaie le bloc d ouverture au service', async () => {
    asMember();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateReservations')
      .mockResolvedValue({ created: [], skipped: [{ resourceId: 'court-1' }] } as never);
    await request(app).post(url).set('Authorization', `Bearer ${token}`).send({
      ...body, holder: 'u-holder',
      openMatch: { targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED', competitive: false },
    });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      openMatch: { targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED', competitive: false },
    }));
  });

  it('sans bloc d ouverture, le service ne reçoit rien', async () => {
    asMember();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateReservations')
      .mockResolvedValue({ created: [], skipped: [{ resourceId: 'court-1' }] } as never);
    await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ openMatch: undefined }));
  });

  // ⚠️ Sans cette ligne dans ERROR_STATUS, le comptoir lirait « Erreur interne du serveur »
  // là où le service a nommé exactement ce qu'il refuse (c'est le 500 des parties genrées).
  it('400 quand on ouvre sans titulaire', async () => {
    asMember();
    jest.spyOn(ReservationService.prototype, 'adminCreateReservations')
      .mockRejectedValue(new Error('OPEN_MATCH_NEEDS_HOLDER'));
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send({ ...body, openMatch: {} });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('OPEN_MATCH_NEEDS_HOLDER');
  });
});
