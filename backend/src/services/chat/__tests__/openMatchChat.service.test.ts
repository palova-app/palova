import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { redisMock } from '../../../__mocks__/redis';
import { OpenMatchChatService } from '../openMatchChat.service';
import { SSEService } from '../../infra/sse.service';
import { reencodeImage } from '../../../utils/imagePipeline';

const mockNotifyOpenMatchChatMessage = jest.fn();
jest.mock('../../../email/notifications', () => ({
  notifyOpenMatchChatMessage: (...args: unknown[]) => mockNotifyOpenMatchChatMessage(...args),
}));
jest.mock('../../../utils/imagePipeline', () => ({ reencodeImage: jest.fn() }));
jest.mock('fs', () => ({ promises: { mkdir: jest.fn(), writeFile: jest.fn(), unlink: jest.fn() } }));

// ──────────────────────────────────────────────
// Helper: prime access mocks for "org" user (participant + organizer)
// ──────────────────────────────────────────────
const RESA_START = new Date('2026-12-19T19:00:00.000Z');
const RESA_RESOURCE = { clubId: 'club-1', name: 'Court 2', club: { timezone: 'Europe/Paris' } };

function primeAccessOk(overrides: { participantUserId?: string; isOrganizer?: boolean } = {}) {
  const participantUserId = overrides.participantUserId ?? 'org';
  const isOrganizer = overrides.isOrganizer ?? true;

  prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
  prismaMock.reservation.findUnique.mockResolvedValue({
    visibility: 'PUBLIC',
    status: 'CONFIRMED',
    startTime: RESA_START,
    resource: RESA_RESOURCE,
    participants: [{ userId: participantUserId, isOrganizer }],
  } as any);
}

describe('OpenMatchChatService', () => {
  let service: OpenMatchChatService;

  beforeEach(() => {
    service = new OpenMatchChatService();
    mockNotifyOpenMatchChatMessage.mockReset().mockResolvedValue(undefined);
  });

  // ─────────────────────────────
  // ACCESS GUARD
  // ─────────────────────────────

  describe('access guard', () => {
    it('permet à un participant de lire les messages', async () => {
      primeAccessOk({ participantUserId: 'viewer', isOrganizer: false });
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);

      const result = await service.listMessages('club-demo', 'resa-1', 'viewer');
      expect(result).toEqual({
        messages: [], canWrite: true, canModerate: false, othersLastReadAt: null,
        resourceName: 'Court 2', startTime: RESA_START.toISOString(), timezone: 'Europe/Paris',
      });
    });

    it('permet à un membre NON participant de lire (chat ouvert à tous)', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        visibility: 'PUBLIC',
        status: 'CONFIRMED',
        startTime: RESA_START,
        resource: RESA_RESOURCE,
        participants: [{ userId: 'org', isOrganizer: true }], // 'stranger' absent de la liste
      } as any);
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
      prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);

      const result = await service.listMessages('club-demo', 'resa-1', 'stranger');
      expect(result).toEqual({
        messages: [], canWrite: true, canModerate: false, othersLastReadAt: null,
        resourceName: 'Court 2', startTime: RESA_START.toISOString(), timezone: 'Europe/Paris',
      });
    });

    // Lire n'est pas adhérer (cf. spec « boîte de réception unique ») : autorise l'accès à un
    // non-membre SANS lui créer d'adhésion — seul l'ENVOI d'un message le ferait.
    it('autorise l’accès d’un non-membre SANS lui créer d’adhésion', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        visibility: 'PUBLIC',
        status: 'CONFIRMED',
        startTime: RESA_START,
        resource: RESA_RESOURCE,
        participants: [{ userId: 'org', isOrganizer: true }],
      } as any);
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
      prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);

      const result = await service.listMessages('club-demo', 'resa-1', 'newcomer');
      expect(prismaMock.clubMembership.create).not.toHaveBeenCalled();
      expect(result).toEqual({
        messages: [], canWrite: true, canModerate: false, othersLastReadAt: null,
        resourceName: 'Court 2', startTime: RESA_START.toISOString(), timezone: 'Europe/Paris',
      });
    });

    it('refuse un membre BLOCKED → MEMBERSHIP_BLOCKED', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);

      await expect(
        service.listMessages('club-demo', 'resa-1', 'blocked-user'),
      ).rejects.toThrow('MEMBERSHIP_BLOCKED');
    });

    // Le corps du fil (feuille OU volet du hub) n'a plus besoin qu'on lui passe viewerIsOrganizer,
    // canModerate, title et timezone : le serveur les porte, cf. spec « boîte de réception unique ».
    it('listMessages porte le contexte du fil (titre, fuseau, droit de modérer via le STAFF)', async () => {
      primeAccessOk({ participantUserId: 'viewer', isOrganizer: false });
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
      prismaMock.clubMember.findFirst.mockResolvedValue({ id: 'staff-1' } as any);

      const out = await service.listMessages('club-demo', 'resa-1', 'viewer');
      expect(out).toEqual(expect.objectContaining({
        canWrite: true, canModerate: true, resourceName: 'Court 2', timezone: 'Europe/Paris',
        startTime: RESA_START.toISOString(),
      }));
      expect(prismaMock.clubMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: 'viewer', clubId: 'club-1', role: { in: ['OWNER', 'ADMIN'] } },
      }));
    });

    it('un participant simple (pas organisateur, pas staff) ne peut pas modérer', async () => {
      primeAccessOk({ participantUserId: 'viewer', isOrganizer: false });
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
      prismaMock.clubMember.findFirst.mockResolvedValue(null as any);

      const out = await service.listMessages('club-demo', 'resa-1', 'viewer');
      expect(out.canModerate).toBe(false);
    });

    it('l’organisateur peut modérer SANS interroger clubMember (déjà tranché)', async () => {
      primeAccessOk({ participantUserId: 'org', isOrganizer: true });
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);

      const out = await service.listMessages('club-demo', 'resa-1', 'org');
      expect(out.canModerate).toBe(true);
      expect(prismaMock.clubMember.findFirst).not.toHaveBeenCalled();
    });

    // Asymétrie centrale : lire n'adhère pas, ENVOYER un message le fait toujours (comme avant).
    it('postMessage, lui, crée bien l’adhésion à la volée pour un non-membre', async () => {
      primeAccessOk({ participantUserId: 'org', isOrganizer: true });
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
      prismaMock.clubMembership.create.mockResolvedValue({ id: 'm1' } as any);
      prismaMock.openMatchMessage.create.mockResolvedValue({
        id: 'msg-1', body: 'coucou', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
        user: { id: 'newcomer', firstName: 'A', lastName: 'B', avatarUrl: null, pseudo: null },
      } as any);
      jest.spyOn(SSEService, 'getInstance').mockReturnValue({ broadcastMatch: jest.fn() } as any);

      await service.postMessage('club-demo', 'resa-1', 'newcomer', 'coucou');
      expect(prismaMock.clubMembership.create).toHaveBeenCalledWith({ data: { userId: 'newcomer', clubId: 'club-1' } });
    });
  });

  // ─────────────────────────────
  // FIL ARCHIVÉ (partie annulée / redevenue privée)
  //
  // Le fil ne disparaît pas avec la partie : les messages restent en base et des
  // notifications déjà parties y pointent. Il passe en LECTURE SEULE, réservée à
  // ceux qu'on a notifiés — participants ∪ auteurs du fil (même ensemble que
  // notifyOpenMatchChatMessage), jamais tout le club.
  // ─────────────────────────────

  describe('fil archivé', () => {
    /** Réservation qui n'est plus « vivante » : annulée par défaut. */
    function primeArchived(overrides: { visibility?: string; status?: string; participantUserId?: string } = {}) {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        visibility: overrides.visibility ?? 'PUBLIC',
        status: overrides.status ?? 'CANCELLED',
        startTime: RESA_START,
        resource: RESA_RESOURCE,
        participants: [{ userId: overrides.participantUserId ?? 'org', isOrganizer: true }],
      } as any);
      prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
    }

    it('partie ANNULÉE : un participant lit encore le fil, en lecture seule', async () => {
      primeArchived({ participantUserId: 'org' });

      const result = await service.listMessages('club-demo', 'resa-1', 'org');

      expect(result).toEqual({
        messages: [], canWrite: false, canModerate: true, othersLastReadAt: null,
        resourceName: 'Court 2', startTime: RESA_START.toISOString(), timezone: 'Europe/Paris',
      });
    });

    it('partie ANNULÉE : un non-participant qui a écrit dans le fil le lit encore', async () => {
      primeArchived({ participantUserId: 'org' });
      prismaMock.openMatchMessage.findFirst.mockResolvedValue({ id: 'm1' } as any);
      prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);

      const result = await service.listMessages('club-demo', 'resa-1', 'bavard');

      expect(prismaMock.openMatchMessage.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { reservationId: 'resa-1', userId: 'bavard' } }),
      );
      expect(result.canWrite).toBe(false);
    });

    it('partie ANNULÉE : un membre étranger au fil ne le lit pas → MATCH_NOT_JOINABLE', async () => {
      primeArchived({ participantUserId: 'org' });
      prismaMock.openMatchMessage.findFirst.mockResolvedValue(null as any);

      await expect(service.listMessages('club-demo', 'resa-1', 'curieux')).rejects.toThrow('MATCH_NOT_JOINABLE');
    });

    it('partie redevenue PRIVÉE : même règle (lecture seule, réservée au fil)', async () => {
      primeArchived({ visibility: 'PRIVATE', status: 'CONFIRMED', participantUserId: 'org' });

      const result = await service.listMessages('club-demo', 'resa-1', 'org');
      expect(result.canWrite).toBe(false);

      primeArchived({ visibility: 'PRIVATE', status: 'CONFIRMED', participantUserId: 'org' });
      prismaMock.openMatchMessage.findFirst.mockResolvedValue(null as any);
      await expect(service.listMessages('club-demo', 'resa-1', 'curieux')).rejects.toThrow('MATCH_NOT_JOINABLE');
    });

    it('écrire dans un fil archivé → MATCH_CHAT_CLOSED (et rien n’est créé)', async () => {
      primeArchived({ participantUserId: 'org' });

      await expect(service.postMessage('club-demo', 'resa-1', 'org', 'coucou')).rejects.toThrow('MATCH_CHAT_CLOSED');
      expect(prismaMock.openMatchMessage.create).not.toHaveBeenCalled();
    });

    it('modifier un message d’un fil archivé → MATCH_CHAT_CLOSED', async () => {
      primeArchived({ participantUserId: 'org' });

      await expect(service.editMessage('club-demo', 'resa-1', 'org', 'm1', 'corrigé')).rejects.toThrow('MATCH_CHAT_CLOSED');
    });

    it('poster une photo dans un fil archivé → MATCH_CHAT_CLOSED', async () => {
      primeArchived({ participantUserId: 'org' });

      await expect(
        service.postImageMessage('club-demo', 'resa-1', 'org', { buffer: Buffer.from('raw'), mimetype: 'image/jpeg' }, ''),
      ).rejects.toThrow('MATCH_CHAT_CLOSED');
    });

    it('une partie PASSÉE mais toujours confirmée reste ÉCRIVABLE (le débrief d’après match)', async () => {
      // Aucune garde de date : c'est exactement ce que promet le lien de l'email de chat.
      primeAccessOk();
      prismaMock.openMatchMessage.create.mockResolvedValue({
        id: 'msg-1', body: 'bien joué', createdAt: new Date(), editedAt: null, deletedAt: null,
        user: { id: 'org', firstName: 'Emil', lastName: 'N', avatarUrl: null, pseudo: null },
      } as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      await expect(service.postMessage('club-demo', 'resa-1', 'org', 'bien joué')).resolves.toBeTruthy();
      broadcastSpy.mockRestore();
    });

    it('la suppression reste possible sur un fil archivé (auteur et modération)', async () => {
      // deleteMessage porte sa propre garde (auteur/organisateur/staff) et NE PASSE PAS par
      // assertChatAccess : sans ça, resolveClubReport ne pourrait plus purger le message
      // signalé d'une partie annulée — exactement le cas où le club doit pouvoir agir.
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        resource: { clubId: 'club-1' },
        participants: [{ userId: 'org', isOrganizer: true }],
      } as any);
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'org', body: 'oups', imageUrl: null,
        createdAt: new Date(), deletedAt: null,
        user: { id: 'org', firstName: 'E', lastName: 'N', avatarUrl: null, pseudo: null },
      } as any);
      prismaMock.openMatchMessage.update.mockResolvedValue({
        id: 'm1', body: 'oups', createdAt: new Date(), editedAt: null, deletedAt: new Date(),
        user: { id: 'org', firstName: 'E', lastName: 'N', avatarUrl: null, pseudo: null },
      } as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      const dto = await service.deleteMessage('club-demo', 'resa-1', 'org', 'm1');

      expect(dto.deleted).toBe(true);
      broadcastSpy.mockRestore();
    });
  });

  // ─────────────────────────────
  // POST MESSAGE
  // ─────────────────────────────

  describe('postMessage', () => {
    it('refuse un body vide/whitespace → VALIDATION_ERROR', async () => {
      primeAccessOk();

      await expect(
        service.postMessage('club-demo', 'resa-1', 'org', '   '),
      ).rejects.toThrow('VALIDATION_ERROR');
    });

    it('crée le message, renvoie le DTO et diffuse en SSE', async () => {
      primeAccessOk();

      const fakeRow = {
        id: 'msg-1',
        body: 'Salut !',
        createdAt: new Date('2026-06-28T10:00:00Z'),
        deletedAt: null,
        user: { id: 'org', firstName: 'Emil', lastName: 'N', avatarUrl: null },
      };
      prismaMock.openMatchMessage.create.mockResolvedValue(fakeRow as any);

      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      const dto = await service.postMessage('club-demo', 'resa-1', 'org', 'Salut !');

      expect(dto.body).toBe('Salut !');
      expect(dto.deleted).toBe(false);
      expect(dto.author.userId).toBe('org');
      expect(broadcastSpy).toHaveBeenCalledWith(
        'resa-1',
        expect.objectContaining({ type: 'chat_message' }),
      );

      broadcastSpy.mockRestore();
    });

    it('expose le pseudo de l’auteur dans le DTO quand renseigné', async () => {
      primeAccessOk();

      const fakeRow = {
        id: 'msg-2',
        body: 'Salut !',
        createdAt: new Date('2026-06-28T10:00:00Z'),
        deletedAt: null,
        user: { id: 'org', firstName: 'Emil', lastName: 'N', avatarUrl: null, pseudo: 'SmashMaster' },
      };
      prismaMock.openMatchMessage.create.mockResolvedValue(fakeRow as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      const dto = await service.postMessage('club-demo', 'resa-1', 'org', 'Salut !');

      expect(dto.author.pseudo).toBe('SmashMaster');
      broadcastSpy.mockRestore();
    });

    it('au-delà de 12 messages/min → RATE_LIMITED', async () => {
      primeAccessOk();
      redisMock.incr.mockResolvedValue(13);
      await expect(service.postMessage('club-demo', 'resa-1', 'org', 'spam')).rejects.toThrow('RATE_LIMITED');
    });
  });

  // ─────────────────────────────
  // POST IMAGE MESSAGE
  // ─────────────────────────────

  describe('postImageMessage', () => {
    beforeEach(() => { (reencodeImage as jest.Mock).mockReset(); });

    it('ré-encode via reencodeImage, écrit sous open-match-chat/, crée le message avec imageUrl', async () => {
      primeAccessOk();
      (reencodeImage as jest.Mock).mockResolvedValue({ buffer: Buffer.from('x'), ext: 'jpg' });
      prismaMock.openMatchMessage.create.mockResolvedValue({
        id: 'msg-1', body: '', imageUrl: 'resa-1/xyz.jpg', createdAt: new Date('2026-06-28T10:00:00Z'), editedAt: null, deletedAt: null,
        user: { id: 'org', firstName: 'Emil', lastName: 'N', avatarUrl: null, pseudo: null },
      } as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      const dto = await service.postImageMessage('club-demo', 'resa-1', 'org', { buffer: Buffer.from('raw'), mimetype: 'image/jpeg' }, '');

      expect(reencodeImage).toHaveBeenCalled();
      expect(dto.imageUrl).toBe('resa-1/xyz.jpg');
      expect(prismaMock.openMatchMessage.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ reservationId: 'resa-1', userId: 'org', imageUrl: expect.stringMatching(/^resa-1\// ) }),
      }));
      broadcastSpy.mockRestore();
    });

    it('accepte une légende vide (contrairement à postMessage)', async () => {
      primeAccessOk();
      (reencodeImage as jest.Mock).mockResolvedValue({ buffer: Buffer.from('x'), ext: 'png' });
      prismaMock.openMatchMessage.create.mockResolvedValue({
        id: 'msg-2', body: '', imageUrl: 'resa-1/abc.png', createdAt: new Date(), editedAt: null, deletedAt: null,
        user: { id: 'org', firstName: 'Emil', lastName: 'N', avatarUrl: null, pseudo: null },
      } as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      await expect(service.postImageMessage('club-demo', 'resa-1', 'org', { buffer: Buffer.from('raw'), mimetype: 'image/png' }, '   ')).resolves.toBeTruthy();
      broadcastSpy.mockRestore();
    });

    it('au-delà de 20 photos/heure → RATE_LIMITED', async () => {
      primeAccessOk();
      redisMock.incr.mockResolvedValue(21);
      await expect(
        service.postImageMessage('club-demo', 'resa-1', 'org', { buffer: Buffer.from('raw'), mimetype: 'image/jpeg' }, ''),
      ).rejects.toThrow('RATE_LIMITED');
    });
  });

  // ─────────────────────────────
  // EDITION (auteur seul)
  // ─────────────────────────────

  describe('editMessage', () => {
    it("l auteur peut modifier son message, edited=true, rebroadcast chat_message", async () => {
      primeAccessOk({ participantUserId: 'org', isOrganizer: true });
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'org', deletedAt: null,
      } as any);
      prismaMock.openMatchMessage.update.mockResolvedValue({
        id: 'm1', body: 'corrigé', createdAt: new Date('2026-06-28T10:00:00Z'), editedAt: new Date('2026-06-28T10:05:00Z'), deletedAt: null,
        user: { id: 'org', firstName: 'A', lastName: 'B', avatarUrl: null },
      } as any);
      const broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});

      const dto = await service.editMessage('club-demo', 'resa-1', 'org', 'm1', '  corrigé  ');

      expect(dto.body).toBe('corrigé');
      expect(dto.edited).toBe(true);
      expect(prismaMock.openMatchMessage.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'm1' }, data: { body: 'corrigé', editedAt: expect.any(Date) },
      }));
      expect(broadcastSpy).toHaveBeenCalledWith('resa-1', expect.objectContaining({ type: 'chat_message' }));
      broadcastSpy.mockRestore();
    });

    it('body vide/whitespace → VALIDATION_ERROR', async () => {
      primeAccessOk();
      await expect(service.editMessage('club-demo', 'resa-1', 'org', 'm1', '   ')).rejects.toThrow('VALIDATION_ERROR');
    });

    it('non-auteur → NOT_ALLOWED', async () => {
      primeAccessOk({ participantUserId: 'curious', isOrganizer: false });
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'someoneElse', deletedAt: null,
      } as any);
      await expect(service.editMessage('club-demo', 'resa-1', 'curious', 'm1', 'x')).rejects.toThrow('NOT_ALLOWED');
    });

    it('message supprimé ou étranger → MESSAGE_NOT_FOUND', async () => {
      primeAccessOk();
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'org', deletedAt: new Date(),
      } as any);
      await expect(service.editMessage('club-demo', 'resa-1', 'org', 'm1', 'x')).rejects.toThrow('MESSAGE_NOT_FOUND');
    });
  });

  // ─────────────────────────────
  // SUPPRESSION (moderation)
  // ─────────────────────────────

  describe('OpenMatchChatService - suppression', () => {
    /** Prépare findUnique + update pour un message signé par authorId. */
    function msgBy(authorId: string) {
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1',
        reservationId: 'resa-1',
        userId: authorId,
        deletedAt: null,
      } as any);
      prismaMock.openMatchMessage.update.mockResolvedValue({
        id: 'm1',
        body: 'ancien message',
        createdAt: new Date('2026-06-28T10:00:00Z'),
        deletedAt: new Date('2026-06-28T10:05:00Z'),
        user: { id: authorId, firstName: 'Cu', lastName: 'Rious', avatarUrl: null },
      } as any);
    }

    let broadcastSpy: jest.SpyInstance;
    beforeEach(() => {
      broadcastSpy = jest.spyOn(SSEService.getInstance(), 'broadcastMatch').mockImplementation(() => {});
    });
    afterEach(() => broadcastSpy.mockRestore());

    it("l auteur peut supprimer son message (tombstone)", async () => {
      // curious a accès (chat ouvert) — la garde de suppression est auteur/organisateur/staff, pas l'accès
      primeAccessOk();
      msgBy('curious');

      const dto = await service.deleteMessage('club-demo', 'resa-1', 'curious', 'm1');
      expect(dto.deleted).toBe(true);
      expect(dto.body).toBe('');
    });

    it("l organisateur peut supprimer le message d un autre", async () => {
      // org is participant + organizer
      primeAccessOk(); // participantUserId='org', isOrganizer=true
      msgBy('curious'); // message authored by curious, not org

      const dto = await service.deleteMessage('club-demo', 'resa-1', 'org', 'm1');
      expect(dto.deleted).toBe(true);
    });

    it("un tiers ne peut pas supprimer (NOT_ALLOWED)", async () => {
      // curious a accès mais le message a été posté par quelqu'un d'autre
      primeAccessOk();
      msgBy('someoneElse'); // message not by curious
      prismaMock.clubMember.findFirst.mockResolvedValue(null as any); // curious is not staff

      await expect(
        service.deleteMessage('club-demo', 'resa-1', 'curious', 'm1'),
      ).rejects.toThrow('NOT_ALLOWED');
    });

    it("un OWNER/ADMIN du club (non participant) peut supprimer", async () => {
      // admin is neither author ('curious') nor organizer ('org') but is OWNER/ADMIN staff
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        resource: { clubId: 'club-1' },
        participants: [{ userId: 'org', isOrganizer: true }],
      } as any);
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'curious',
        body: 'test msg', createdAt: new Date('2026-06-28T10:00:00Z'), deletedAt: null,
        user: { id: 'curious', firstName: 'Cu', lastName: 'Rious', avatarUrl: null },
      } as any);
      prismaMock.clubMember.findFirst.mockResolvedValue({ id: 'cm1' } as any);
      prismaMock.openMatchMessage.update.mockResolvedValue({
        id: 'm1', body: 'test msg', createdAt: new Date('2026-06-28T10:00:00Z'),
        deletedAt: new Date('2026-06-28T10:05:00Z'),
        user: { id: 'curious', firstName: 'Cu', lastName: 'Rious', avatarUrl: null },
      } as any);

      const dto = await service.deleteMessage('club-demo', 'resa-1', 'admin', 'm1');
      expect(dto.deleted).toBe(true);
    });

    it("double suppression est idempotente (pas de re-broadcast)", async () => {
      // message already deleted; author re-tries → returns tombstone without calling update or broadcast
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({
        resource: { clubId: 'club-1' },
        participants: [{ userId: 'curious', isOrganizer: false }],
      } as any);
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        id: 'm1', reservationId: 'resa-1', userId: 'curious',
        body: 'already deleted msg', createdAt: new Date('2026-06-28T10:00:00Z'),
        deletedAt: new Date('2026-06-28T10:05:00Z'),
        user: { id: 'curious', firstName: 'Cu', lastName: 'Rious', avatarUrl: null },
      } as any);

      const dto = await service.deleteMessage('club-demo', 'resa-1', 'curious', 'm1');
      expect(dto.deleted).toBe(true);
      expect(prismaMock.openMatchMessage.update).not.toHaveBeenCalled();
      expect(broadcastSpy).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────
  // MARK READ
  // ─────────────────────────────

  // Le comptage par notifications (unreadCount(slug, userId) + markRead(slug, reservationId,
  // userId) à 3 arguments) a été REMPLACÉ par le curseur de lecture OpenMatchChatRead — même
  // mécanique que le DM et le groupe, cf. spec « boîte de réception unique ». Le fil non listé
  // par /parties n'a plus besoin de rester compté : il se lit désormais dans la boîte.
  describe('markRead', () => {
    it('pose le curseur ET éteint la cloche du fil', async () => {
      prismaMock.openMatchChatRead.upsert.mockResolvedValue({} as any);
      prismaMock.notification.updateMany.mockResolvedValue({ count: 1 } as any);

      const result = await service.markRead('resa-1', 'user-1');

      expect(prismaMock.openMatchChatRead.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { reservationId_userId: { reservationId: 'resa-1', userId: 'user-1' } },
      }));
      expect(prismaMock.notification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1', type: 'open_match.message', readAt: null,
          data: { path: ['matchId'], equals: 'resa-1' },
        }),
      }));
      expect(result.lastReadAt).toEqual(expect.any(String));
    });
  });

  // ─────────────────────────────
  // COUNT UNREAD
  // ─────────────────────────────

  describe('countUnread', () => {
    it('2 requêtes, jamais une par fil', async () => {
      prismaMock.openMatchChatRead.findMany.mockResolvedValue([
        { reservationId: 'r1', lastReadAt: new Date('2026-09-01T10:00:00Z') },
        { reservationId: 'r2', lastReadAt: new Date('2026-09-02T10:00:00Z') },
      ] as any);
      prismaMock.openMatchMessage.count.mockResolvedValue(3 as any);

      await expect(service.countUnread('user-1')).resolves.toBe(3);
      expect(prismaMock.openMatchMessage.count).toHaveBeenCalledTimes(1);
      const arg = prismaMock.openMatchMessage.count.mock.calls[0][0] as any;
      // L'auteur d'un message de partie est `userId`, PAS `authorId` (contrairement au groupe).
      expect(arg.where.userId).toEqual({ not: 'user-1' });
      expect(arg.where.deletedAt).toBeNull();
      expect(arg.where.OR).toHaveLength(2);
    });

    it('renvoie 0 sans requête de comptage si le lecteur n’a aucun fil', async () => {
      prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);
      await expect(service.countUnread('user-1')).resolves.toBe(0);
      expect(prismaMock.openMatchMessage.count).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────
  // IMAGE PATH FOR (route GET streamée)
  // ─────────────────────────────

  describe('imagePathFor', () => {
    it('message avec image trouvé → absPath sous OPEN_MATCH_CHAT_DIR + mime déduit de l’extension', async () => {
      primeAccessOk();
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        reservationId: 'resa-1', imageUrl: 'resa-1/xyz.jpg', deletedAt: null,
      } as any);

      const r = await service.imagePathFor('club-demo', 'resa-1', 'org', 'msg-1');

      expect(r.mime).toBe('image/jpeg');
      expect(r.absPath).toEqual(expect.stringContaining('resa-1'));
      expect(r.absPath.endsWith('xyz.jpg')).toBe(true);
    });

    it('message supprimé → MESSAGE_NOT_FOUND', async () => {
      primeAccessOk();
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        reservationId: 'resa-1', imageUrl: 'resa-1/xyz.jpg', deletedAt: new Date(),
      } as any);
      await expect(service.imagePathFor('club-demo', 'resa-1', 'org', 'msg-1')).rejects.toThrow('MESSAGE_NOT_FOUND');
    });

    it("message d'une autre réservation → MESSAGE_NOT_FOUND", async () => {
      primeAccessOk();
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        reservationId: 'resa-autre', imageUrl: 'resa-autre/xyz.jpg', deletedAt: null,
      } as any);
      await expect(service.imagePathFor('club-demo', 'resa-1', 'org', 'msg-1')).rejects.toThrow('MESSAGE_NOT_FOUND');
    });

    it('message sans image → MESSAGE_NOT_FOUND', async () => {
      primeAccessOk();
      prismaMock.openMatchMessage.findUnique.mockResolvedValue({
        reservationId: 'resa-1', imageUrl: null, deletedAt: null,
      } as any);
      await expect(service.imagePathFor('club-demo', 'resa-1', 'org', 'msg-1')).rejects.toThrow('MESSAGE_NOT_FOUND');
    });

    it('sans accès au chat (pas membre actif) → propage l’erreur d’accès', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);
      await expect(service.imagePathFor('club-demo', 'resa-1', 'blocked-user', 'msg-1')).rejects.toThrow('MEMBERSHIP_BLOCKED');
    });
  });
});

// ⚠️ L'édition n'avait AUCUN frein alors que chaque enregistrement rediffuse le message en
// SSE à tous les lecteurs du fil : une boucle de modifications martelait tout le monde.
// Bucket PROPRE (jamais 'match:post') — corriger une faute ne doit pas consommer le droit
// d'envoyer un message, ni l'inverse.
describe('rate-limit de l’édition', () => {
  it('au-delà de 20 modifications/min → RATE_LIMITED', async () => {
    const service = new OpenMatchChatService();
    primeAccessOk();
    redisMock.incr.mockResolvedValue(21);

    await expect(service.editMessage('club-demo', 'resa-1', 'org', 'm1', 'encore')).rejects.toThrow('RATE_LIMITED');
    expect(prismaMock.openMatchMessage.update).not.toHaveBeenCalled();
  });
});

// listInboxThreads : la source « chat de partie » pour la boîte de réception unique. ⚠️ Les
// fils ARCHIVÉS (partie annulée ou redevenue privée) restent listés : c'est leur SEULE porte,
// /parties ne les montre plus.
describe('listInboxThreads', () => {
  const service = new OpenMatchChatService();
  beforeEach(() => jest.clearAllMocks());

  const row = (over: Record<string, unknown> = {}) => ({
    id: 'r1', startTime: new Date('2026-12-19T19:00:00.000Z'), status: 'CONFIRMED', visibility: 'PUBLIC',
    resource: { name: 'Court 2', club: { slug: 'demo', name: 'Padel Arena', accentColor: '#d6ff3f' } },
    openMatchMessages: [{ body: 'coucou', imageUrl: null, userId: 'u2', deletedAt: null, createdAt: new Date('2026-09-05T10:00:00Z') }],
    ...over,
  });

  it('un fil sans message n’entre pas dans la boîte (garde côté requête)', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    await expect(service.listInboxThreads('u1')).resolves.toEqual([]);
    const arg = prismaMock.reservation.findMany.mock.calls[0][0] as any;
    expect(arg.where.openMatchMessages).toEqual({ some: {} });
  });

  it('un fil FERMÉ (partie annulée) reste listé, marqué', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([row({ status: 'CANCELLED' })] as any);
    prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);
    (prismaMock.openMatchMessage.groupBy as jest.Mock).mockResolvedValue([] as any);
    const rows = await service.listInboxThreads('u1');
    expect(rows[0]).toEqual(expect.objectContaining({
      kind: 'match', id: 'r1', title: 'Court 2', state: 'closed', stateLabel: 'Partie annulée',
      club: { slug: 'demo', name: 'Padel Arena', accentColor: '#d6ff3f' },
    }));
  });

  it('un fil OUVERT porte le compteur de non-lus calculé par groupBy', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([row()] as any);
    prismaMock.openMatchChatRead.findMany.mockResolvedValue([] as any);
    (prismaMock.openMatchMessage.groupBy as jest.Mock).mockResolvedValue([{ reservationId: 'r1', _count: { _all: 5 } }] as any);
    const rows = await service.listInboxThreads('u1');
    expect(rows[0].unreadCount).toBe(5);
    expect(rows[0].state).toBe('open');
    expect(rows[0].stateLabel).toBeNull();
  });
});
