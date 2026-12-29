import '../../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../../../__mocks__/prisma';
import { OpenMatchService, ParticipantPaymentGoneError } from '../openMatch.service';
import { LEGAL_SOCLE_WHERE } from '../../club/legalSocle';
import { PackageService } from '../../caisse/package.service';
import { StripeService } from '../../caisse/stripe.service';

const mockNotifyJoin = jest.fn();
const mockNotifyLeft = jest.fn();
const mockNotifyRemoved = jest.fn();
const mockNotifyAdded = jest.fn();
jest.mock('../../../email/notifications', () => ({
  notifyOpenMatchJoin: (...args: unknown[]) => mockNotifyJoin(...args),
  notifyOpenMatchLeft: (...args: unknown[]) => mockNotifyLeft(...args),
  notifyOpenMatchRemoved: (...args: unknown[]) => mockNotifyRemoved(...args),
  notifyOpenMatchAdded: (...args: unknown[]) => mockNotifyAdded(...args),
}));

// Le matcheur d'alertes est câblé sur la libération de place (best-effort) : on le mocke.
const matchAndNotifyMock = jest.fn().mockResolvedValue([]);
jest.mock('../../alert/matchAlert.service', () => ({
  MatchAlertService: jest.fn().mockImplementation(() => ({ matchAndNotify: matchAndNotifyMock })),
}));

// Le remboursement au départ (refundOnLeave) passe par RefundService : on le mocke.
const refundMock = jest.fn().mockResolvedValue({ id: 'refund-1' });
jest.mock('../../caisse/refund.service', () => ({
  RefundService: jest.fn().mockImplementation(() => ({ refund: refundMock })),
}));

const future = (h = 48) => new Date(Date.now() + h * 3_600_000);

describe('OpenMatchService', () => {
  let service: OpenMatchService;
  beforeEach(() => {
    service = new OpenMatchService();
    mockNotifyJoin.mockReset().mockResolvedValue(undefined);
    mockNotifyLeft.mockReset().mockResolvedValue(undefined);
    mockNotifyRemoved.mockReset().mockResolvedValue(undefined);
    mockNotifyAdded.mockReset().mockResolvedValue(undefined);
    matchAndNotifyMock.mockReset().mockResolvedValue([]);
    refundMock.mockReset().mockResolvedValue({ id: 'refund-1' });
    // Défaut : aucun paiement en ligne à rembourser (refundOnLeave) — les tests de départ qui
    // ne portent pas sur le remboursement n'ont pas à le mocker.
    prismaMock.payment.findMany.mockResolvedValue([] as any);
    // Défaut : rien encaissé sur le terrain (reste dû = plein tarif) — c'est le comportement
    // historique de `joinOpenMatch`, avant l'ajout du plafond au reste dû. Les tests qui
    // exercent spécifiquement ce plafond posent leur propre agrégat.
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: null, refundedAmount: null } } as any);
    // `levelSystemEnabled` est lu par resolveActiveClub : sans lui, le stub le rend `undefined`
    // (falsy) et TOUT le niveau serait masqué — chaque test de niveau échouerait pour une
    // raison sans rapport. Le club de référence classe ses joueurs.
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', levelSystemEnabled: true } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    // Default: sport found (needed by RatingService.getLevelsBySport in listOpenMatches)
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
    // Default: no ratings (additive — tests that need specific ratings override this)
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    // Default: aucune notification non lue (listOpenMatches l'utilise pour unreadCount)
    prismaMock.notification.findMany.mockResolvedValue([] as any);
  });

  describe('listOpenMatches', () => {
    it('liste les parties PUBLIC/CONFIRMED à venir avec places restantes et appartenance du viewer', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [
            { userId: 'org', isOrganizer: true, team: null, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } },
            { userId: 'viewer', isOrganizer: false, team: null, user: { firstName: 'V', lastName: 'B', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      const where = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where).toEqual(expect.objectContaining({
        visibility: 'PUBLIC', status: 'CONFIRMED',
        resource: { clubId: 'club-demo', clubSport: { sport: { key: { in: ['padel', 'tennis'] } } } },
      }));
      expect(where.startTime.gt).toBeInstanceOf(Date);
      expect(out[0].maxPlayers).toBe(4);
      expect(out[0].spotsLeft).toBe(2);
      expect(out[0].full).toBe(false);
      expect(out[0].viewerIsParticipant).toBe(true);
      expect(out[0].viewerIsOrganizer).toBe(false); // viewer est partenaire, pas organisateur
      expect(out[0].players).toHaveLength(2);
      // Chaque joueur reçoit un côté concret 1 ou 2 (dérivé), jamais null.
      const match = out[0];
      for (const player of match.players) {
        expect([1, 2]).toContain(player.team);
      }
      // Répartition par défaut (null → 1,1,2,2) : au plus la moitié par côté.
      const side1 = match.players.filter((p: any) => p.team === 1).length;
      expect(side1).toBeLessThanOrEqual(match.maxPlayers / 2);
    });

    it('expose une place G/D concrète (slot) par joueur — slot explicite honoré, les autres comblés', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [
            { userId: 'org', isOrganizer: true, team: 1, slot: 1, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } },
            { userId: 'viewer', isOrganizer: false, team: 1, slot: null, user: { firstName: 'V', lastName: 'B', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      const byId = Object.fromEntries(out[0].players.map((p: any) => [p.userId, p]));
      expect(byId.org).toMatchObject({ team: 1, slot: 1 });      // slot explicite honoré (D)
      expect(byId.viewer).toMatchObject({ team: 1, slot: 0 });   // non assigné → comble G
    });

    it('expose le sport du terrain sur chaque partie', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [], openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('club-demo', 'viewer');

      expect(match.sport).toEqual({ key: 'padel', name: 'Padel' });
    });

    it('expose competitive dans le DTO', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49), competitive: false,
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [], openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('club-demo', 'viewer');

      expect(match.competitive).toBe(false);
    });

    it('expose gender (matchGender) dans le DTO', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49), matchGender: 'MIXED',
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [], openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('club-demo', 'viewer');

      expect(match.gender).toBe('MIXED');
    });

    it('expose le pseudo par joueur quand renseigné', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [
            { userId: 'org', isOrganizer: true, team: null, user: { firstName: 'Org', lastName: 'A', avatarUrl: null, pseudo: 'SmashMaster' } },
            { userId: 'viewer', isOrganizer: false, team: null, user: { firstName: 'V', lastName: 'B', avatarUrl: null, pseudo: null } },
          ], openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('club-demo', 'viewer');

      const byId = Object.fromEntries(match.players.map((p: any) => [p.userId, p]));
      expect(byId.org.pseudo).toBe('SmashMaster');
      expect(byId.viewer.pseudo).toBeNull();
    });

    it('gender = null quand la résa n est pas genrée', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [], openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('club-demo', 'viewer');

      expect(match.gender).toBeNull();
    });

    it('expose cardVersion : stable pour un même état, change après un join', async () => {
      const t0 = future(48); const t1 = future(49);
      const org = { userId: 'org', isOrganizer: true, team: null, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } };
      const row = {
        id: 'm1', startTime: t0, endTime: t1,
        resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
        participants: [org], openMatchMessages: [], _count: { openMatchMessages: 0 },
      };
      prismaMock.reservation.findMany.mockResolvedValue([row] as any);
      const [a] = await service.listOpenMatches('club-demo', null);
      const [b] = await service.listOpenMatches('club-demo', null);
      expect(a.cardVersion).toMatch(/^[0-9a-f]{12}$/);
      expect(b.cardVersion).toBe(a.cardVersion);

      const joiner = { userId: 'u2', isOrganizer: false, team: null, user: { firstName: 'V', lastName: 'B', avatarUrl: null } };
      prismaMock.reservation.findMany.mockResolvedValue([{ ...row, participants: [org, joiner] }] as any);
      const [c] = await service.listOpenMatches('club-demo', null);
      expect(c.cardVersion).not.toBe(a.cardVersion);
    });

    // ⚠️ Élargir la seule ÉCRITURE ne servait à rien : sans ce filtre-ci, une partie de tennis
    // se créait puis n'apparaissait NULLE PART, sans qu'un message l'explique. Le filtre passe
    // donc par `openMatchClubSportWhere()`, point de passage unique des lectures.
    it('ne remonte que les sports à parties ouvertes (padel et tennis)', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
      await service.listOpenMatches('club-demo', 'viewer');
      const where = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.resource.clubSport.sport.key.in).toEqual(['padel', 'tennis']);
    });

    it('ne requiert PAS d adhésion : un non-membre ou un anonyme voit la liste', async () => {
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any); // non-membre
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
      await expect(service.listOpenMatches('club-demo', 'viewer')).resolves.toEqual([]);
      await expect(service.listOpenMatches('club-demo', null)).resolves.toEqual([]);
    });

    it('viewer anonyme (null) : tous les flags viewer sont false', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [{ userId: 'org', isOrganizer: true, user: { firstName: 'O', lastName: 'A', avatarUrl: null } }],
          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const out = await service.listOpenMatches('club-demo', null);

      expect(out[0].viewerIsParticipant).toBe(false);
      expect(out[0].viewerIsOrganizer).toBe(false);
    });

    it('lève CLUB_NOT_FOUND si le club n existe pas', async () => {
      prismaMock.club.findUnique.mockResolvedValue(null as any);
      await expect(service.listOpenMatches('inconnu', 'viewer')).rejects.toThrow('CLUB_NOT_FOUND');
    });

    it('annote les joueurs avec leur niveau et expose la fourchette cible', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm2', startTime: future(48), endTime: future(49),
          targetLevelMin: 3, targetLevelMax: 5,
          resource: { id: 'court-2', name: 'Court 2', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [
            { userId: 'player-rated', isOrganizer: true, user: { firstName: 'Alice', lastName: 'A', avatarUrl: null } },
            { userId: 'player-no-rating', isOrganizer: false, user: { firstName: 'Bob', lastName: 'B', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'player-rated', sportId: 'sport-padel', displayLevel: 4, rd: 80, isProvisional: false },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      expect(out[0].targetLevelMin).toBe(3);
      expect(out[0].targetLevelMax).toBe(5);

      const ratedPlayer = out[0].players.find((p: any) => p.userId === 'player-rated');
      expect(ratedPlayer?.level).toEqual({ level: 4, tier: 'Intermédiaire', isProvisional: false, reliability: 93 });

      const unratedPlayer = out[0].players.find((p: any) => p.userId === 'player-no-rating');
      expect(unratedPlayer?.level).toBeNull();
    });

    // Le DTO alimente la carte OG publique (PNG sans auth) : le niveau doit être coupé À LA
    // SOURCE, pas seulement masqué au rendu. Les bornes survivent en base à la désactivation
    // (leur écriture est gatée sur le sport, pas sur le réglage) — d'où la fourchette ici.
    it('club à niveau désactivé : ni fourchette ni niveau de joueur dans le DTO', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', levelSystemEnabled: false } as any);
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm2', startTime: future(48), endTime: future(49),
          targetLevelMin: 3, targetLevelMax: 5,
          resource: { id: 'court-2', name: 'Court 2', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [
            { userId: 'player-rated', isOrganizer: true, user: { firstName: 'Alice', lastName: 'A', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'player-rated', sportId: 'sport-padel', displayLevel: 4, rd: 80, isProvisional: false },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      expect(out[0].targetLevelMin).toBeNull();
      expect(out[0].targetLevelMax).toBeNull();
      expect(out[0].players[0].level).toBeNull();
      expect(out[0].levelSystemEnabled).toBe(false);
    });

    // Le hash versionne l'og:image ET l'URL de partage (?s=) : s'il ne bougeait pas, WhatsApp
    // et le cache disque continueraient de servir la carte AVEC les niveaux.
    it('club à niveau désactivé : cardVersion diffère du même match niveau activé', async () => {
      const row = [{
        id: 'm2', startTime: future(48), endTime: future(49),
        targetLevelMin: null, targetLevelMax: null,
        resource: { id: 'court-2', name: 'Court 2', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
        participants: [{ userId: 'p1', isOrganizer: true, user: { firstName: 'A', lastName: 'A', avatarUrl: null } }],
        openMatchMessages: [], _count: { openMatchMessages: 0 },
      }];
      prismaMock.reservation.findMany.mockResolvedValue(row as any);
      const on = (await service.listOpenMatches('club-demo', null))[0].cardVersion;

      prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', levelSystemEnabled: false } as any);
      prismaMock.reservation.findMany.mockResolvedValue(row as any);
      const off = (await service.listOpenMatches('club-demo', null))[0].cardVersion;

      expect(off).not.toBe(on);
    });

    it('attribue le niveau du sport du terrain (padel vs tennis) à chaque joueur', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'match-padel', startTime: future(48), endTime: future(49),
          resource: { id: 'court-padel', name: 'Court Padel', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [
            { userId: 'player-a', isOrganizer: true, user: { firstName: 'Alice', lastName: 'A', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
        {
          id: 'match-tennis', startTime: future(48), endTime: future(49),
          resource: { id: 'court-tennis', name: 'Court Tennis', attributes: { format: 'double' }, clubSport: { sport: { key: 'tennis' } } },
          participants: [
            { userId: 'player-a', isOrganizer: false, user: { firstName: 'Alice', lastName: 'A', avatarUrl: null } },
          ],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      // getLevelsBySport : sport.findMany + playerRating.findMany
      prismaMock.sport.findMany.mockResolvedValue([
        { id: 'sport-padel', key: 'padel' },
        { id: 'sport-tennis', key: 'tennis' },
      ] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'player-a', sportId: 'sport-padel', displayLevel: 5, rd: 80, isProvisional: false },
        { userId: 'player-a', sportId: 'sport-tennis', displayLevel: 7, rd: 350, isProvisional: true },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      // Partie padel : player-a doit avoir niveau padel (5)
      const padelMatch = out.find((m: any) => m.id === 'match-padel');
      expect(padelMatch?.players[0].level).toEqual({ level: 5, tier: expect.any(String), isProvisional: false, reliability: 93 });

      // Partie tennis : player-a doit avoir niveau tennis (7)
      const tennisMatch = out.find((m: any) => m.id === 'match-tennis');
      expect(tennisMatch?.players[0].level).toEqual({ level: 7, tier: expect.any(String), isProvisional: true, reliability: 50 });
    });

    it('annote chaque partie avec unreadCount issu des notifications non lues', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'rOpen', startTime: future(48), endTime: future(49),
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [{ userId: 'org', isOrganizer: true, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } }],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
        {
          id: 'rOther', startTime: future(72), endTime: future(73),
          resource: { id: 'court-2', name: 'Court 2', attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } },
          participants: [{ userId: 'org', isOrganizer: true, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } }],          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      // 2 notifications non lues pour rOpen, aucune pour rOther
      prismaMock.notification.findMany.mockResolvedValue([
        { data: { matchId: 'rOpen' } },
        { data: { matchId: 'rOpen' } },
      ] as any);

      const out = await service.listOpenMatches('club-demo', 'viewer');

      const open = out.find((m: any) => m.id === 'rOpen');
      const other = out.find((m: any) => m.id === 'rOther');
      expect(open?.unreadCount).toBe(2);
      expect(other?.unreadCount).toBe(0);
    });
  });

  describe('joinOpenMatch', () => {
    const lockRow = (over: Record<string, unknown> = {}) =>
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{
        id: 'm1', status: 'CONFIRMED', visibility: 'PUBLIC', start_time: future(48), end_time: future(49.5), resource_id: 'court-1', total_price: '24', ...over,
      }]);
    const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    // ⚠️ `club` fait partie du select depuis que le join décide lui-même de la couverture par
    // abonnement (creux/plein + fuseau) : sans lui, chaque test de join tombe sur un `undefined`.
    const resource = (over: Record<string, unknown> = {}) =>
      prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: { format: 'double' },
        club: { offPeakHours: null, timezone: 'Europe/Paris' },
        ...over,
      } as any);

    it('ajoute le joueur, gèle les parts sur les 4 places du double (organisateur absorbe la place vide) et notifie l organisateur', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.joinOpenMatch('club-demo', 'm1', 'user-3');

      expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ reservationId: 'm1', userId: 'user-3', isOrganizer: false }),
      }));
      // Part gelée : 24 € / 4 places = 6 € par place vendue ; 3 présents sur 4, l'organisateur
      // absorbe la 4e place vide → 12 € pour lui, 6 € pour chacun des deux autres.
      const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
      expect(updates).toHaveLength(3);
      const byId = Object.fromEntries(updates.map((c) => [c[0].where.id, Number(c[0].data.share)]));
      expect(byId).toEqual({ p1: 12, p2: 6, p3: 6 });
      expect(mockNotifyJoin).toHaveBeenCalledWith('m1', 'user-3');
    });

    it('un échec d envoi d email ne fait pas échouer le join', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      mockNotifyJoin.mockRejectedValue(new Error('SMTP down'));

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).resolves.toBeDefined();
      expect(mockNotifyJoin).toHaveBeenCalled();
    });

    it('répond sans attendre la notification (fire-and-forget) — un SMTP lent ne retarde pas le join', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      // La notif ne se résout jamais pendant ce test : si le join l'attendait, le test « pendrait ».
      mockNotifyJoin.mockImplementation(() => new Promise<void>(() => {}));

      const result = await service.joinOpenMatch('club-demo', 'm1', 'user-3');

      // `objectContaining` : le join rend aussi `dueCents` (ce qui reste à régler après
      // l'abonnement), lu par le client pour n'ouvrir le formulaire de carte que s'il y a
      // quelque chose à payer.
      expect(result).toEqual(expect.objectContaining({ id: 'm1' }));
      expect(mockNotifyJoin).toHaveBeenCalledWith('m1', 'user-3');
    });

    it('lève MATCH_FULL quand le terrain est complet', async () => {
      happyTx(); lockRow(); resource({ attributes: { format: 'single' } }); // max 2
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('MATCH_FULL');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('lève ALREADY_JOINED si le joueur est déjà participant', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-3', isOrganizer: false },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('ALREADY_JOINED');
    });

    it('lève MATCH_NOT_JOINABLE si la partie est privée', async () => {
      happyTx(); lockRow({ visibility: 'PRIVATE' }); resource();
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('MATCH_NOT_JOINABLE');
    });

    it('lève MATCH_IN_PAST si le créneau est déjà passé', async () => {
      happyTx(); lockRow({ start_time: new Date(Date.now() - 3_600_000) }); resource();
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('MATCH_IN_PAST');
    });

    it('lève CLUB_MISMATCH si la résa est d un autre club', async () => {
      happyTx(); lockRow(); resource({ clubId: 'autre-club' });
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('CLUB_MISMATCH');
    });

    it('un non-membre qui rejoint voit son adhésion ACTIVE créée à la volée', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.clubMembership.findUnique.mockResolvedValue(null as any); // non-membre
      prismaMock.clubMembership.create.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.joinOpenMatch('club-demo', 'm1', 'user-new');

      expect(prismaMock.clubMembership.create).toHaveBeenCalledWith({ data: { userId: 'user-new', clubId: 'club-demo' } });
      expect(prismaMock.reservationParticipant.create).toHaveBeenCalled();
    });

    it('un membre BLOCKED ne peut pas rejoindre (MEMBERSHIP_BLOCKED)', async () => {
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3')).rejects.toThrow('MEMBERSHIP_BLOCKED');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('join ciblé : crée le participant avec team/slot explicites', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0 },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 2, slot: 1 });

      expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ reservationId: 'm1', userId: 'user-3', team: 2, slot: 1 }),
      }));
    });

    it('join ciblé sans slot : team explicite, slot null (dérivé à la lecture)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0 },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 2 });

      expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ team: 2, slot: null }),
      }));
    });

    it('lève TEAM_SLOT_TAKEN si la place visée est occupée (slot explicite)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0 },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 1, slot: 0 }))
        .rejects.toThrow('TEAM_SLOT_TAKEN');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('lève TEAM_SLOT_TAKEN aussi contre le layout dérivé (participant sans team/slot explicites)', async () => {
      happyTx(); lockRow(); resource();
      // org sans team/slot → le layout effectif le place en (1, G) : cette place n'est PAS libre.
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: null, slot: null },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 1, slot: 0 }))
        .rejects.toThrow('TEAM_SLOT_TAKEN');
    });

    it('lève TEAM_SIDE_FULL si le côté visé est plein', async () => {
      happyTx(); lockRow(); resource(); // double → half = 2
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0 },
        { id: 'p2', userId: 'user-2', isOrganizer: false, team: 1, slot: 1 },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 1 }))
        .rejects.toThrow('TEAM_SIDE_FULL');
    });

    it('lève TEAM_INVALID sur team hors {1,2} ou slot hors bornes', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0 },
      ] as any);

      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 3 }))
        .rejects.toThrow('TEAM_INVALID');
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 1, slot: 5 }))
        .rejects.toThrow('TEAM_INVALID');
    });

    it('sans cible : participant créé sans team/slot (comportement historique)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.joinOpenMatch('club-demo', 'm1', 'user-3');

      const data = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
      expect(data.team).toBeUndefined();
      expect(data.slot).toBeUndefined();
    });

    // --- Parties genrées ---
    it('WOMEN : un homme est refusé (GENDER_NOT_FEMALE)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'WOMEN' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'FEMALE' } },
      ] as any);
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-male')).rejects.toThrow('GENDER_NOT_FEMALE');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('WOMEN : une femme rejoint', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'WOMEN' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'FEMALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'FEMALE' } },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-female')).resolves.toEqual(expect.objectContaining({ id: 'm1' }));
    });

    it('MIXED : un 2e homme sur la même équipe est refusé (GENDER_TEAM_FULL)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'MALE' } },
      ] as any);
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-male2', { team: 1 })).rejects.toThrow('GENDER_TEAM_FULL');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('MIXED sans cible : un homme est placé sur une équipe compatible (équipe 2)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'MALE' } },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      await service.joinOpenMatch('club-demo', 'm1', 'user-male2');
      const data = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
      expect(data.team).toBe(2);
    });

    it('matchGender null : comportement inchangé (aucune contrainte)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue(null as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'FEMALE' } },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      await expect(service.joinOpenMatch('club-demo', 'm1', 'user-male')).resolves.toEqual(expect.objectContaining({ id: 'm1' }));
    });

    describe('rejoindre en réglant avec son avoir (2026-08-12)', () => {
      const joinAvecPackage = () => {
        happyTx(); lockRow({ total_price: '40' });
        // ⚠️ `clubSport` : c'est lui qui donne le sport, donc ce qu'un abonnement peut couvrir.
        resource({ clubSport: { sport: { key: 'padel' } } });
        prismaMock.reservationParticipant.findMany.mockResolvedValue([
          { id: 'p1', userId: 'org', isOrganizer: true },
        ] as any);
        prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
        prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.user.findUnique.mockResolvedValue({ firstName: 'Sophie', lastName: 'L' } as any);
      };

      it('consomme le solde ET écrit une ligne de caisse attribuée au joueur', async () => {
        // ⚠️ LE risque du chantier : consommer l'avoir sans écrire le Payment. Le joueur aurait
        // payé, le club ne verrait rien, et le reste dû ne descendrait pas.
        joinAvecPackage();
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-2', userId: 'user-3', clubId: 'club-demo', kind: 'WALLET',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-2' });

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({
            method: 'WALLET',
            sourcePackageId: 'pkg-2',
            amount: new Prisma.Decimal(10),
            payerName: 'Sophie L',
            participantId: 'p2',
          }),
        }));
      });

      it('refuse un solde qui n appartient pas au joueur', async () => {
        joinAvecPackage();
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-2', userId: 'AUTRE', clubId: 'club-demo', kind: 'WALLET',
        } as any);

        await expect(
          service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-2' }),
        ).rejects.toThrow('PACKAGE_NOT_FOUND');
        expect(prismaMock.payment.create).not.toHaveBeenCalled();
      });

      it("n'écrit AUCUN paiement quand le terrain est déjà soldé", async () => {
        // Un Payment de 0 € pollue le journal et le reçu.
        joinAvecPackage();
        prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 40, refundedAmount: 0 } } as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-2', userId: 'user-3', clubId: 'club-demo', kind: 'WALLET',
        } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-2' });

        expect(prismaMock.payment.create).not.toHaveBeenCalled();
        expect(prismaMock.memberPackage.updateMany).not.toHaveBeenCalled();
      });

      it('abonnement à remise + PORTE-MONNAIE : l abonnement passe d abord, le solde sort du porte-monnaie', async () => {
        // Le porte-monnaie paie en euros : cumuler lui fait dépenser 5 € au lieu de 10 €.
        joinAvecPackage();
        prismaMock.subscription.findMany.mockResolvedValue([{
          id: 'sub-1', sportKeys: ['padel'], offPeakOnly: false,
          benefit: 'DISCOUNT', discountPercent: 50, dailyCap: null, weeklyCap: null,
        }] as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-2', userId: 'user-3', clubId: 'club-demo', kind: 'WALLET',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-2' });

        const montants = (prismaMock.payment.create as jest.Mock).mock.calls.map((c) => [c[0].data.method, String(c[0].data.amount)]);
        expect(montants).toEqual(expect.arrayContaining([['SUBSCRIPTION', '5'], ['WALLET', '5']]));
      });

      it('abonnement à remise + CARNET À ENTRÉES : le carnet paie TOUT, l abonnement ne s applique pas', async () => {
        // ⚠️ Une entrée vaut UNE PLACE, quel que soit le montant : cumuler ferait brûler une
        // entrée entière pour une demi-place — le joueur perdrait ce qu'il a acheté.
        joinAvecPackage();
        prismaMock.subscription.findMany.mockResolvedValue([{
          id: 'sub-1', sportKeys: ['padel'], offPeakOnly: false,
          benefit: 'DISCOUNT', discountPercent: 50, dailyCap: null, weeklyCap: null,
        }] as any);
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-3', userId: 'user-3', clubId: 'club-demo', kind: 'ENTRIES',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-3' });

        const montants = (prismaMock.payment.create as jest.Mock).mock.calls.map((c) => [c[0].data.method, String(c[0].data.amount)]);
        expect(montants).toEqual([['PACK_CREDIT', '10']]);
        // …et le plafond jour/semaine de l'abonnement n'est pas entamé non plus.
        expect(prismaMock.payment.count).not.toHaveBeenCalled();
      });

      it('carnet : consomme 1 entrée, le Payment vaut la part réellement due', async () => {
        joinAvecPackage();
        prismaMock.memberPackage.findUnique.mockResolvedValue({
          id: 'pkg-3', userId: 'user-3', clubId: 'club-demo', kind: 'ENTRIES',
        } as any);
        prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'PACKAGE', packageId: 'pkg-3' });

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ method: 'PACK_CREDIT', amount: new Prisma.Decimal(10) }),
        }));
      });
    });

    describe('l abonnement s applique en REJOIGNANT (trou du 2026-08-17)', () => {
      // Avant ce correctif, seuls la réservation (`confirmReservation`) et le balayage de la
      // caisse savaient appliquer un abonnement. Un abonné qui rejoignait une partie ouverte se
      // voyait réclamer sa part — et, s'il choisissait « payer en ligne », la payait par CARTE.
      const abonneIllimite = () => {
        happyTx(); lockRow({ total_price: '40' });
        // ⚠️ `clubSport` : c'est lui qui donne le sport, donc ce qu'un abonnement peut couvrir.
        resource({ clubSport: { sport: { key: 'padel' } } });
        prismaMock.reservationParticipant.findMany.mockResolvedValue([
          { id: 'p1', userId: 'org', isOrganizer: true },
        ] as any);
        prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p2' } as any);
        prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
        prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
        prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
        prismaMock.subscription.findMany.mockResolvedValue([{
          id: 'sub-1', sportKeys: ['padel'], offPeakOnly: false,
          benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
        }] as any);
      };

      it('écrit un paiement SUBSCRIPTION sur SA place et n annonce plus rien à régler', async () => {
        abonneIllimite();

        const out = await service.joinOpenMatch('club-demo', 'm1', 'user-3');

        expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({
            method: 'SUBSCRIPTION',
            sourceSubscriptionId: 'sub-1',
            // ⚠️ `participantId` : sans lui, la couverture baisserait le reste dû du terrain
            // sans que SA place apparaisse réglée — le comptoir réclamerait sa part à
            // l'organisateur.
            participantId: 'p2',
            amount: new Prisma.Decimal(10),
          }),
        }));
        expect(out.dueCents).toBe(0);
      });

      it('marque la place PAYÉE, donc aucune tenue de place même en « payer en ligne »', async () => {
        abonneIllimite();

        await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'ONLINE' });

        // La ligne naît sans échéance : il n'y a pas de tunnel bancaire à traverser.
        const created = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
        expect(created.paymentStatus).toBe('NONE');
        expect(created.paymentDeadline).toBeNull();
        expect(prismaMock.reservationParticipant.update).toHaveBeenCalledWith(expect.objectContaining({
          where: { id: 'p2' }, data: { paymentStatus: 'PAID', paymentDeadline: null },
        }));
      });

      it('n applique rien quand le terrain est déjà soldé (pas de Payment de 0 €)', async () => {
        abonneIllimite();
        prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 40, refundedAmount: 0 } } as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3');

        expect(prismaMock.payment.create).not.toHaveBeenCalled();
      });

      it('sans abonnement applicable, le join reste EXACTEMENT ce qu il était', async () => {
        abonneIllimite();
        prismaMock.subscription.findMany.mockResolvedValue([] as any);

        const out = await service.joinOpenMatch('club-demo', 'm1', 'user-3', undefined, { settle: 'ONLINE' });

        expect(prismaMock.payment.create).not.toHaveBeenCalled();
        expect(out.dueCents).toBe(1000);
        const created = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
        expect(created.paymentStatus).toBe('DUE');
        expect(created.paymentDeadline).toBeInstanceOf(Date);
      });

      it('n applique pas un abonnement heures creuses sur un créneau plein tarif', async () => {
        abonneIllimite();
        prismaMock.subscription.findMany.mockResolvedValue([{
          id: 'sub-creux', sportKeys: ['padel'], offPeakOnly: true,
          benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
        }] as any);

        await service.joinOpenMatch('club-demo', 'm1', 'user-3');

        expect(prismaMock.payment.create).not.toHaveBeenCalled();
      });
    });
  });

  describe('leaveOpenMatch', () => {
    const lockRow = () => (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{ id: 'm1', resource_id: 'court-1', total_price: '24' }]);
    const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));

    it('retire le partenaire et gèle les parts restantes sur les 4 places (pas de re-répartition entre présents)', async () => {
      happyTx(); lockRow();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-3', isOrganizer: false },
        { id: 'p3', userId: 'user-4', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.leaveOpenMatch('club-demo', 'm1', 'user-3');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
      // Part gelée : 24 € / 4 places = 6 € par place. Restants org + user-4 (2 places sur 4
      // désormais occupées) → l'organisateur absorbe les 2 places vides : 18 € pour lui, 6 € pour user-4.
      const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
      expect(updates).toHaveLength(2);
      const byId = Object.fromEntries(updates.map((c) => [c[0].where.id, Number(c[0].data.share)]));
      expect(byId).toEqual({ p1: 18, p3: 6 });
    });

    it('lève ORGANIZER_CANNOT_LEAVE si l organisateur tente de quitter', async () => {
      happyTx(); lockRow();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
      ] as any);

      await expect(service.leaveOpenMatch('club-demo', 'm1', 'org')).rejects.toThrow('ORGANIZER_CANNOT_LEAVE');
      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
    });

    it('lève PARTICIPANT_NOT_FOUND si le joueur n est pas dans la partie', async () => {
      happyTx(); lockRow();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
      ] as any);

      await expect(service.leaveOpenMatch('club-demo', 'm1', 'inconnu')).rejects.toThrow('PARTICIPANT_NOT_FOUND');
    });

    // CONTRAT : le départ volontaire ne regarde NI la visibilité NI le sport de la réservation.
    // C'est ce qui permet au bouton « Quitter » de Mon agenda de couvrir aussi une invitation sur
    // la résa PRIVÉE d'un ami, sans endpoint dédié. Ajouter un filtre `visibility: 'PUBLIC'` ici
    // (ce qui ressemble à un oubli à corriger) casserait cette surface.
    it('laisse un joueur quitter une réservation PRIVÉE non padel (invitation d un ami)', async () => {
      happyTx();
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([
        { id: 'm1', visibility: 'PRIVATE', resource_id: 'court-tennis', total_price: '24' },
      ]);
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'invite', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await expect(service.leaveOpenMatch('club-demo', 'm1', 'invite')).resolves.toEqual({ id: 'm1' });
      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
    });
  });

  describe('addOpenMatchPlayer', () => {
    const lockRow = (over: Record<string, unknown> = {}) =>
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{
        id: 'm1', status: 'CONFIRMED', visibility: 'PUBLIC', start_time: future(48), resource_id: 'court-1', total_price: '24', ...over,
      }]);
    const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    const resource = (over: Record<string, unknown> = {}) =>
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', attributes: { format: 'double' }, ...over } as any);

    // Miroir exact du chemin réservation : la place visée est jugée telle quelle (2026-08-19).
    it('mixte : la place visée est refusée si le sexe y est déjà représenté', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'MALE' } },
      ] as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);

      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3', { team: 1 }))
        .rejects.toThrow('GENDER_TEAM_FULL');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('l organisateur ajoute un membre actif, gèle les parts sur les 4 places et notifie le joueur ajouté', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3');

      expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ reservationId: 'm1', userId: 'user-3', isOrganizer: false }),
      }));
      // Part gelée : 24 € / 4 places = 6 € par place ; l'organisateur absorbe la place vide restante.
      const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
      expect(updates).toHaveLength(3);
      const byId = Object.fromEntries(updates.map((c) => [c[0].where.id, Number(c[0].data.share)]));
      expect(byId).toEqual({ p1: 12, p2: 6, p3: 6 });
      expect(mockNotifyAdded).toHaveBeenCalledWith('m1', 'user-3');
    });

    it('un non-organisateur ne peut pas ajouter (NOT_ORGANIZER)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-3', isOrganizer: false },
      ] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'user-3', 'user-4')).rejects.toThrow('NOT_ORGANIZER');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('refuse une cible non-membre (MEMBERSHIP_REQUIRED)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      // 1er appel = acteur (resolveActiveMember) ACTIVE ; 2e = cible (dans la tx) null
      (prismaMock.clubMembership.findUnique as jest.Mock).mockReset()
        .mockResolvedValueOnce({ status: 'ACTIVE' } as any)
        .mockResolvedValueOnce(null as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).rejects.toThrow('MEMBERSHIP_REQUIRED');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('refuse une cible bloquée (MEMBERSHIP_BLOCKED)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      (prismaMock.clubMembership.findUnique as jest.Mock).mockReset()
        .mockResolvedValueOnce({ status: 'ACTIVE' } as any)
        .mockResolvedValueOnce({ status: 'BLOCKED' } as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).rejects.toThrow('MEMBERSHIP_BLOCKED');
    });

    it('refuse une cible déjà présente (ALREADY_JOINED)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-3', isOrganizer: false },
      ] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).rejects.toThrow('ALREADY_JOINED');
    });

    it('refuse si la partie est complète (MATCH_FULL)', async () => {
      happyTx(); lockRow(); resource({ attributes: { format: 'single' } }); // max 2
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true },
        { id: 'p2', userId: 'user-2', isOrganizer: false },
      ] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).rejects.toThrow('MATCH_FULL');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('refuse une partie passée (MATCH_IN_PAST)', async () => {
      happyTx(); lockRow({ start_time: new Date(Date.now() - 3_600_000) }); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).rejects.toThrow('MATCH_IN_PAST');
    });

    it('un échec d email ne fait pas échouer l ajout', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      mockNotifyAdded.mockRejectedValue(new Error('SMTP down'));
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).resolves.toBeDefined();
    });

    it('répond sans attendre la notification (fire-and-forget)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p1', userId: 'org', isOrganizer: true }] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      // La notif ne se résout jamais : si l'ajout l'attendait, le test « pendrait ».
      mockNotifyAdded.mockImplementation(() => new Promise<void>(() => {}));

      const result = await service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3');

      expect(result).toEqual({ id: 'm1' });
      expect(mockNotifyAdded).toHaveBeenCalledWith('m1', 'user-3');
    });

    it('lève VALIDATION_ERROR si targetUserId est vide ou absent', async () => {
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', '')).rejects.toThrow('VALIDATION_ERROR');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('WOMEN : ajout d un homme refusé (GENDER_NOT_FEMALE)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'WOMEN' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'FEMALE' } },
      ] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-male')).rejects.toThrow('GENDER_NOT_FEMALE');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });

    it('MIXED : ajout d un 2e homme (aucune équipe compatible) refusé (GENDER_TEAM_FULL)', async () => {
      happyTx(); lockRow(); resource();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE' } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: 'MALE' } },
        { id: 'p2', userId: 'user-2', isOrganizer: false, team: 2, slot: 0, user: { sex: 'MALE' } },
      ] as any);
      await expect(service.addOpenMatchPlayer('club-demo', 'm1', 'org', 'user-male3')).rejects.toThrow('GENDER_TEAM_FULL');
      expect(prismaMock.reservationParticipant.create).not.toHaveBeenCalled();
    });
  });

  describe('removeOpenMatchPlayer', () => {
    const lockRow = () => (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{ id: 'm1', start_time: future(48), resource_id: 'court-1', total_price: '24' }]);
    const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    const parts = () => prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true },
      { id: 'p2', userId: 'user-3', isOrganizer: false },
      { id: 'p3', userId: 'user-4', isOrganizer: false },
    ] as any);

    it('l organisateur retire un joueur, gèle les parts restantes sur les 4 places et notifie le joueur retiré', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.removeOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p2' } });
      // Part gelée : 24 € / 4 places = 6 € par place. org + user-4 restants, org absorbe les 2 places vides.
      const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
      expect(updates).toHaveLength(2); // org + user-4
      const byId = Object.fromEntries(updates.map((c) => [c[0].where.id, Number(c[0].data.share)]));
      expect(byId).toEqual({ p1: 18, p3: 6 });
      expect(mockNotifyRemoved).toHaveBeenCalledWith('m1', 'user-3');
      expect(mockNotifyLeft).not.toHaveBeenCalled();
      // Une place s'est libérée → le matcheur d'alertes horaires est déclenché (best-effort).
      expect(matchAndNotifyMock).toHaveBeenCalledWith('m1');
    });

    it('un non-organisateur ne peut pas retirer un autre joueur (NOT_ORGANIZER)', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      await expect(service.removeOpenMatchPlayer('club-demo', 'm1', 'user-3', 'user-4')).rejects.toThrow('NOT_ORGANIZER');
      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
    });

    it('on ne peut pas retirer l organisateur (CANNOT_REMOVE_ORGANIZER)', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      await expect(service.removeOpenMatchPlayer('club-demo', 'm1', 'org', 'org')).rejects.toThrow('ORGANIZER_CANNOT_LEAVE');
    });

    it('départ volontaire : notifie l organisateur', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.removeOpenMatchPlayer('club-demo', 'm1', 'user-3', 'user-3');

      expect(mockNotifyLeft).toHaveBeenCalledWith('m1', 'user-3');
      expect(mockNotifyRemoved).not.toHaveBeenCalled();
    });

    it('un échec d email ne fait pas échouer le retrait', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      mockNotifyRemoved.mockRejectedValue(new Error('SMTP down'));

      await expect(service.removeOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3')).resolves.toBeDefined();
    });

    it('répond sans attendre la notification ni le matcheur d alertes (fire-and-forget)', async () => {
      happyTx(); lockRow(); parts();
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo' } as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      // Ni la notif ni le matcheur ne se résolvent : si le retrait les attendait, le test « pendrait ».
      mockNotifyRemoved.mockImplementation(() => new Promise<void>(() => {}));
      matchAndNotifyMock.mockImplementation(() => new Promise(() => {}));

      const result = await service.removeOpenMatchPlayer('club-demo', 'm1', 'org', 'user-3');

      expect(result).toEqual({ id: 'm1' });
      expect(mockNotifyRemoved).toHaveBeenCalledWith('m1', 'user-3');
    });
  });

  describe('remboursement au départ', () => {
    const armerDepart = (matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF', heuresAvant: number) => {
      // `serializableTx` appelle `prisma.$transaction(fn, ...)` : sans ce repli, le mock
      // renvoie `undefined` au lieu d'exécuter le callback (même piège que les autres describe).
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.club.findUnique.mockResolvedValue({
        id: 'club-demo', status: 'ACTIVE', levelSystemEnabled: true,
        matchLeaveRefund, cancellationCutoffHours: 24,
      } as any);
      prismaMock.$queryRaw.mockResolvedValue([
        { start_time: future(heuresAvant), resource_id: 'court-1', total_price: '25.00' },
      ] as any);
      prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: { format: 'double' },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', userId: 'org', isOrganizer: true },
        { id: 'p-a', userId: 'a', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-1', amount: '6.25', refundedAmount: '0', method: 'ONLINE' },
      ] as any);
    };

    it('ALWAYS : rembourse même hors du délai d’annulation', async () => {
      armerDepart('ALWAYS', 2); // 2 h avant, très en dehors des 24 h
      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');

      expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-1', amount: 6.25, feeRefund: 'return' })); // frais en ligne rendu
    });

    it('WITHIN_CUTOFF : ne rembourse pas hors du délai', async () => {
      armerDepart('WITHIN_CUTOFF', 2);
      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');

      expect(refundMock).not.toHaveBeenCalled();
    });

    it('WITHIN_CUTOFF : rembourse dans le délai', async () => {
      armerDepart('WITHIN_CUTOFF', 72);
      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');

      expect(refundMock).toHaveBeenCalledTimes(1);
    });

    it('un remboursement en échec ne fait pas échouer le départ', async () => {
      armerDepart('ALWAYS', 72);
      refundMock.mockRejectedValueOnce(new Error('STRIPE_DOWN'));

      await expect(service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a'))
        .resolves.toEqual({ id: 'res-1' });
    });

    it('une panne DB au moment de chercher les paiements fait échouer le départ (rien n’a encore été supprimé)', async () => {
      // ⚠️ La recherche des paiements se fait maintenant AVANT la suppression, dans la même
      // transaction — une panne ici doit faire échouer (et rejouer) toute la transaction, pas
      // seulement passer sous silence : le contraire laisserait une suppression déjà commitée
      // sans savoir quoi rembourser (exactement le bug corrigé le 2026-08-09).
      armerDepart('ALWAYS', 72);
      prismaMock.payment.findMany.mockRejectedValueOnce(new Error('DB_DOWN'));

      await expect(service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a'))
        .rejects.toThrow('DB_DOWN');
      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
      expect(refundMock).not.toHaveBeenCalled();
    });

    it('cherche les paiements du participant AVANT de le supprimer (Payment.participantId passe à NULL sinon)', async () => {
      armerDepart('ALWAYS', 72);
      const ordre: string[] = [];
      prismaMock.payment.findMany.mockImplementationOnce((async () => {
        ordre.push('findMany');
        return [{ id: 'pay-1', amount: '6.25', refundedAmount: '0', method: 'ONLINE' }];
      }) as any);
      prismaMock.reservationParticipant.delete.mockImplementationOnce((async () => {
        ordre.push('delete');
        return {};
      }) as any);

      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');

      expect(ordre).toEqual(['findMany', 'delete']);
    });

    it('quitter la partie recredite le porte-monnaie, pas un avoir (2026-08-12)', async () => {
      // Aucun code : `refundOnLeave` parcourt déjà TOUS les paiements du participant, sans
      // regarder le moyen, et délègue à RefundService (Stripe pour ONLINE, recrédit
      // porte-monnaie/carnet pour un prépayé via `sourcePackageId`). Ce test verrouille un
      // comportement acquis PAR ACCIDENT — il pourrait cesser de l'être sans que rien le signale.
      armerDepart('ALWAYS', 72);
      prismaMock.payment.findMany.mockResolvedValue([
        { id: 'pay-9', amount: '10.00', refundedAmount: '0', method: 'WALLET' },
      ] as any);

      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');

      expect(refundMock).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay-9', method: 'WALLET', amount: 10 }));
    });

    it('rien à rembourser quand le joueur réglait au club', async () => {
      armerDepart('ALWAYS', 72);
      prismaMock.payment.findMany.mockResolvedValue([] as any);

      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a');
      expect(refundMock).not.toHaveBeenCalled();
    });

    it('un participant DUE (règlement en cours, non confirmé) qui part est journalisé, sans tenter de remboursement', async () => {
      armerDepart('ALWAYS', 72);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', userId: 'org', isOrganizer: true },
        { id: 'p-a', userId: 'a', isOrganizer: false, paymentStatus: 'DUE' },
      ] as any);
      prismaMock.payment.findMany.mockResolvedValue([] as any); // rien encaissé pour ce participant

      await expect(service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'a', 'a'))
        .resolves.toEqual({ id: 'res-1' });
      // Best-effort, borné au log : aucun Payment n'existe encore pour ce participant DUE,
      // donc refundOnLeave n'a rien à rembourser (cf. commentaire de removeOpenMatchPlayer).
      expect(refundMock).not.toHaveBeenCalled();
    });
  });

  describe('setTeams', () => {
    // FOR UPDATE lock : start_time + resource_id (pas d'autre colonne nécessaire).
    const lockRow = (over: Record<string, unknown> = {}) =>
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{ start_time: future(48), resource_id: 'court-1', ...over }]);
    const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    const resource = (over: Record<string, unknown> = {}) =>
      prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', attributes: { format: 'double' }, ...over } as any);
    // findMany est appelé 2× (acteur puis applyTeams) ; le mock renvoie le même tableau,
    // qui porte id + userId + isOrganizer pour couvrir les deux select.
    const parts = () => prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true },
      { id: 'p2', userId: 'user-2', isOrganizer: false },
      { id: 'p3', userId: 'user-3', isOrganizer: false },
      { id: 'p4', userId: 'user-4', isOrganizer: false },
    ] as any);

    it('persiste les côtés choisis pour une partie 2v2 (organisateur)', async () => {
      happyTx(); lockRow(); resource(); parts();
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.setTeams('club-demo', 'm1', 'org', {
        org: 2, 'user-2': 2, 'user-3': 1, 'user-4': 1,
      });

      // Reconstruit id → côté depuis les updates persistés (mock prisma : pas de round-trip DB).
      const byId: Record<string, number> = {};
      for (const call of (prismaMock.reservationParticipant.update as jest.Mock).mock.calls) {
        byId[call[0].where.id] = call[0].data.team;
      }
      const team1 = Object.keys(byId).filter((id) => byId[id] === 1).sort();
      const team2 = Object.keys(byId).filter((id) => byId[id] === 2).sort();
      expect(team1).toEqual(['p3', 'p4']); // user-3 + user-4 côté 1
      expect(team2).toEqual(['p1', 'p2']); // org + user-2 côté 2
    });

    it('persiste aussi les places G/D quand slots est fourni', async () => {
      happyTx(); lockRow(); resource(); parts();
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.setTeams('club-demo', 'm1', 'org',
        { org: 1, 'user-2': 1, 'user-3': 2, 'user-4': 2 },
        { org: 1, 'user-2': 0, 'user-3': 0, 'user-4': 1 });

      const byId: Record<string, { team: number; slot?: number }> = {};
      for (const call of (prismaMock.reservationParticipant.update as jest.Mock).mock.calls) {
        byId[call[0].where.id] = call[0].data;
      }
      expect(byId.p1).toEqual({ team: 1, slot: 1 });
      expect(byId.p2).toEqual({ team: 1, slot: 0 });
      expect(byId.p3).toEqual({ team: 2, slot: 0 });
      expect(byId.p4).toEqual({ team: 2, slot: 1 });
    });

    it('refuse deux joueurs sur la même place (TEAM_SLOT_TAKEN)', async () => {
      happyTx(); lockRow(); resource(); parts();
      await expect(service.setTeams('club-demo', 'm1', 'org',
        { org: 1, 'user-2': 1, 'user-3': 2, 'user-4': 2 },
        { org: 0, 'user-2': 0, 'user-3': 0, 'user-4': 1 },
      )).rejects.toThrow('TEAM_SLOT_TAKEN');
    });

    it('refuse un côté sur-rempli (TEAM_SIDE_FULL)', async () => {
      happyTx(); lockRow(); resource(); parts();
      await expect(service.setTeams('club-demo', 'm1', 'org', {
        org: 1, 'user-2': 1, 'user-3': 1, 'user-4': 2,
      })).rejects.toThrow('TEAM_SIDE_FULL');
    });

    it('refuse un non-organisateur (NOT_ORGANIZER)', async () => {
      happyTx(); lockRow(); resource(); parts();
      await expect(service.setTeams('club-demo', 'm1', 'user-2', {
        org: 1, 'user-2': 2, 'user-3': 1, 'user-4': 2,
      })).rejects.toThrow('NOT_ORGANIZER');
    });

    // Participants sexués (2 hommes + 2 femmes) pour les parties mixtes.
    const sexedParts = () => prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'h1', isOrganizer: true,  user: { sex: 'MALE' } },
      { id: 'p2', userId: 'h2', isOrganizer: false, user: { sex: 'MALE' } },
      { id: 'p3', userId: 'f1', isOrganizer: false, user: { sex: 'FEMALE' } },
      { id: 'p4', userId: 'f2', isOrganizer: false, user: { sex: 'FEMALE' } },
    ] as any);

    it('MIXED : refuse un layout mettant 2 hommes sur la même équipe (GENDER_TEAM_FULL)', async () => {
      happyTx(); lockRow(); resource(); sexedParts();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      await expect(service.setTeams('club-demo', 'm1', 'h1',
        { h1: 1, h2: 1, f1: 2, f2: 2 })).rejects.toThrow('GENDER_TEAM_FULL');
    });

    it('MIXED : accepte 1H+1F par équipe', async () => {
      happyTx(); lockRow(); resource(); sexedParts();
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: 'MIXED' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
      await expect(service.setTeams('club-demo', 'm1', 'h1',
        { h1: 1, f1: 1, h2: 2, f2: 2 })).resolves.toEqual({ id: 'm1' });
    });
  });

  describe('getOpenMatch', () => {
    const row = (over: Record<string, unknown> = {}) => ({
      id: 'm1', startTime: future(48), endTime: future(49),
      visibility: 'PUBLIC', status: 'CONFIRMED',
      targetLevelMin: null, targetLevelMax: null,
      resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubId: 'club-demo', clubSport: { sport: { key: 'padel', name: 'Padel' } } },
      participants: [
        { userId: 'org', isOrganizer: true, team: null, user: { firstName: 'Org', lastName: 'A', avatarUrl: null } },
      ],
      openMatchMessages: [], _count: { openMatchMessages: 0 },
      ...over,
    });

    it('renvoie la partie avec les flags du viewer (membre)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row() as any);
      const out = await service.getOpenMatch('club-demo', 'm1', 'org');
      expect(out.id).toBe('m1');
      expect(out.resourceName).toBe('Court 1');
      expect(out.sport).toEqual({ key: 'padel', name: 'Padel' });
      expect(out.maxPlayers).toBe(4);
      expect(out.spotsLeft).toBe(3);
      expect(out.viewerIsOrganizer).toBe(true);
      expect(out.viewerIsParticipant).toBe(true);
      for (const p of out.players) expect([1, 2]).toContain(p.team);
    });

    it('renvoie la partie pour un viewer anonyme (flags à false)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row() as any);
      const out = await service.getOpenMatch('club-demo', 'm1', null);
      expect(out.viewerIsParticipant).toBe(false);
      expect(out.viewerIsOrganizer).toBe(false);
      expect(out.unreadCount).toBe(0);
    });

    it('expose aussi le pseudo (DTO partagé avec listOpenMatches)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({
        participants: [{ userId: 'org', isOrganizer: true, team: null, user: { firstName: 'Org', lastName: 'A', avatarUrl: null, pseudo: 'SmashMaster' } }],
      }) as any);
      const out = await service.getOpenMatch('club-demo', 'm1', null);
      expect(out.players[0].pseudo).toBe('SmashMaster');
    });

    it('autorise une partie déjà passée (lien partagé résout toujours)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ startTime: new Date(Date.now() - 3_600_000), endTime: new Date() }) as any);
      const out = await service.getOpenMatch('club-demo', 'm1', null);
      expect(out.id).toBe('m1');
    });

    it('404 RESERVATION_NOT_FOUND si introuvable', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(null as any);
      await expect(service.getOpenMatch('club-demo', 'nope', null)).rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    it('404 si visibilité non PUBLIC', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ visibility: 'PRIVATE' }) as any);
      await expect(service.getOpenMatch('club-demo', 'm1', null)).rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    it('404 si la partie appartient à un autre club', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ resource: { id: 'c', name: 'X', attributes: {}, clubId: 'autre-club', clubSport: { sport: { key: 'padel', name: 'Padel' } } } }) as any);
      await expect(service.getOpenMatch('club-demo', 'm1', null)).rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    it('404 si le sport n’a pas de parties ouvertes', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({ resource: { id: 'c', name: 'X', attributes: {}, clubId: 'club-demo', clubSport: { sport: { key: 'badminton', name: 'Badminton' } } } }) as any);
      await expect(service.getOpenMatch('club-demo', 'm1', null)).rejects.toThrow('RESERVATION_NOT_FOUND');
    });

    it('sert une partie de TENNIS (2 places, prix divisé en deux)', async () => {
      prismaMock.reservation.findUnique.mockResolvedValue(row({
        totalPrice: '20.00',
        resource: { id: 'c', name: 'Court 1', attributes: { format: 'double' }, clubId: 'club-demo', clubSport: { sport: { key: 'tennis', name: 'Tennis' } } },
      }) as any);
      const out = await service.getOpenMatch('club-demo', 'm1', null);
      // ⚠️ `capacityFor('tennis')` = 2, LÀ où `playerCount('double')` rendait 4 : sans ce
      // basculement, la partie vendait quatre places sur un court de tennis et divisait le
      // prix en quatre — sans recours, le format d'un terrain n'étant réglable nulle part.
      expect(out.maxPlayers).toBe(2);
      expect(out.pricePerPlayer).toBe('10.00');
    });

    describe('amountDueCents — le du du prochain arrivant est plafonne (2026-08-12)', () => {
      // totalPrice: 40, format double ⇒ maxPlayers 4 ⇒ pricePerPlayer '10.00'.
      const paiement = (amount: number) => ({ amount: new Prisma.Decimal(amount), refundedAmount: new Prisma.Decimal(0) });

      it('annonce 0 quand le terrain est deja solde par l organisateur', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(row({ totalPrice: '40.00', payments: [paiement(40)] }) as any);
        const out = await service.getOpenMatch('club-demo', 'm1', null);
        // pricePerPlayer (le prix AFFICHÉ de la place) ne bouge pas : la part gelée est une
        // promesse « le prix ne MONTE pas », pas « tu paieras forcément ».
        expect(out.pricePerPlayer).toBe('10.00');
        expect(out.amountDueCents).toBe(0);
      });

      it('annonce la part quand rien n a ete regle', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(row({ totalPrice: '40.00', payments: [] }) as any);
        const out = await service.getOpenMatch('club-demo', 'm1', null);
        expect(out.amountDueCents).toBe(1000);
      });

      it('rabat sur le reliquat quand il est plus petit que la part', async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(row({ totalPrice: '40.00', payments: [paiement(36)] }) as any);
        const out = await service.getOpenMatch('club-demo', 'm1', null);
        expect(out.amountDueCents).toBe(400);
      });

      it("ne publie jamais le reste du BRUT — seul amountDueCents sort du serveur", async () => {
        prismaMock.reservation.findUnique.mockResolvedValue(row({ totalPrice: '40.00', payments: [paiement(15)] }) as any);
        const out = await service.getOpenMatch('club-demo', 'm1', null);
        expect(out).not.toHaveProperty('remainingDueCents');
      });
    });
  });

  describe('listNationalOpenMatches', () => {
    const clubProj = { slug: 'padel-arena-paris', name: 'Padel Arena Paris', city: 'Paris', timezone: 'Europe/Paris', accentColor: '#5e93da', logoUrl: null, latitude: 48.85, longitude: 2.35, department: 'Paris', departmentCode: '75' };
    /** Même club, tel qu'il sort de Prisma : le réglage est SÉLECTIONNÉ mais retiré du DTO. */
    const clubRow = (levelSystemEnabled = true) => ({ ...clubProj, levelSystemEnabled });
    const row = (id: string, participants: unknown[], over: Record<string, unknown> = {}) => ({
      id, startTime: future(24), endTime: future(25),
      targetLevelMin: null, targetLevelMax: null, totalPrice: '25.00',
      resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' }, clubId: 'club-demo', clubSport: { sport: { key: 'padel', name: 'Padel' } }, club: clubRow() },
      participants,
      ...over,
    });
    const player = (userId: string) => ({ userId, isOrganizer: userId === 'org', team: null, slot: null, user: { firstName: 'P', lastName: userId, avatarUrl: null } });

    it('filtre PUBLIC/CONFIRMED + sports à parties ouvertes + club ACTIVE opt-in, fenêtre 14 jours', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([row('m1', [player('org')])] as any);

      const out = await service.listNationalOpenMatches();

      const args = (prismaMock.reservation.findMany as jest.Mock).mock.calls[0][0];
      expect(args.where).toEqual(expect.objectContaining({
        visibility: 'PUBLIC', status: 'CONFIRMED',
        // `sitePublished` en plus du socle légal : un club en préparation ne peuple pas les
        // parties nationales, même socle complet et opt-in coché.
        resource: { club: { status: 'ACTIVE', sitePublished: true, listOpenMatchesNationally: true, ...LEGAL_SOCLE_WHERE }, clubSport: { sport: { key: { in: ['padel', 'tennis'] } } } },
      }));
      expect(args.where.startTime.gt).toBeInstanceOf(Date);
      expect(args.where.startTime.lte).toBeInstanceOf(Date);
      expect(args.where.startTime.lte.getTime() - args.where.startTime.gt.getTime()).toBe(14 * 24 * 3_600_000);
      expect(args.take).toBe(120);
      expect(args.include.resource.select.club.select).toEqual(
        expect.objectContaining({ latitude: true, longitude: true, department: true, departmentCode: true }),
      );
      expect(out[0]).toMatchObject({ id: 'm1', spotsLeft: 3, full: false, sport: { key: 'padel', name: 'Padel' }, club: clubProj });
      // Chaque joueur reçoit un côté concret (dérivé effectiveTeams), comme les cartes club.
      for (const p of out[0].players) expect([1, 2]).toContain(p.team);
    });

    // La vitrine multi-clubs ne doit pas être le seul endroit où « rejoindre » se propose sans
    // annoncer le prix — même formule que toDTO (parties d'un seul club).
    it('expose le prix par joueur, comme toDTO', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([row('m1', [player('org')])] as any);

      const out = await service.listNationalOpenMatches();

      expect(out[0].pricePerPlayer).toBe('6.25');
    });

    // Vitrine multi-clubs : le réglage se lit club PAR club. Un club sans classement n'expose
    // rien, son voisin garde ses niveaux — dans la MÊME réponse.
    it('masque le niveau des seules parties dont le club a coupé le classement', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        row('avec', [player('org')], { targetLevelMin: 3, targetLevelMax: 5 }),
        row('sans', [player('org2')], {
          targetLevelMin: 3, targetLevelMax: 5,
          resource: { id: 'court-9', name: 'Court 9', attributes: { format: 'double' }, clubId: 'club-b', clubSport: { sport: { key: 'padel', name: 'Padel' } }, club: clubRow(false) },
        }),
      ] as any);
      prismaMock.sport.findMany.mockResolvedValue([{ id: 'sport-padel', key: 'padel' }] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([
        { userId: 'org', sportId: 'sport-padel', displayLevel: 4, rd: 80, isProvisional: false },
        { userId: 'org2', sportId: 'sport-padel', displayLevel: 4, rd: 80, isProvisional: false },
      ] as any);

      const out = await service.listNationalOpenMatches();
      const avec = out.find((m) => m.id === 'avec')!;
      const sans = out.find((m) => m.id === 'sans')!;

      expect(avec.targetLevelMin).toBe(3);
      expect(avec.players[0].level).not.toBeNull();
      expect(sans.targetLevelMin).toBeNull();
      expect(sans.targetLevelMax).toBeNull();
      expect(sans.players[0].level).toBeNull();
    });

    it('le réglage lui-même ne fuit pas dans la projection `club` du DTO', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([row('m1', [player('org')])] as any);
      const out = await service.listNationalOpenMatches();
      expect(out[0].club).toEqual(clubProj);
      expect(out[0].club).not.toHaveProperty('levelSystemEnabled');
    });

    it('exclut les parties pleines et cape à 60 résultats', async () => {
      const fullMatch = row('full', ['a', 'b', 'c', 'd'].map(player));
      const open = Array.from({ length: 70 }, (_, i) => row(`m${i}`, [player('org')]));
      prismaMock.reservation.findMany.mockResolvedValue([fullMatch, ...open] as any);

      const out = await service.listNationalOpenMatches();

      expect(out).toHaveLength(60);
      expect(out.every((m: { id: string }) => m.id !== 'full')).toBe(true);
    });

    it('liste vide si aucune partie', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([] as any);
      await expect(service.listNationalOpenMatches()).resolves.toEqual([]);
    });
  });

  describe('parts gelées sur la capacité', () => {
    // Terrain à 25 €, padel double (4 places), organisateur + 1 joueur déjà présent.
    const armerJoin = () => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([
        { status: 'CONFIRMED', visibility: 'PUBLIC', start_time: future(48), end_time: future(49.5),
          resource_id: 'court-1', total_price: '25.00' },
      ] as any);
      prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: { format: 'double' },
        club: { offPeakHours: null, timezone: 'Europe/Paris' },
      } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: null } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', userId: 'org', isOrganizer: true, team: null, slot: null, user: { sex: null } },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p-new' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
    };

    it('un joueur qui rejoint se voit attribuer le quart du prix, pas la moitié', async () => {
      armerJoin();
      await service.joinOpenMatch('padel-arena-paris', 'res-1', 'joueur');

      const parts = prismaMock.reservationParticipant.update.mock.calls
        .map(([args]: any[]) => [args.where.id, String(args.data.share)]);
      expect(parts).toEqual(
        expect.arrayContaining([['p-new', '6.25'], ['p-org', '18.75']]),
      );
    });

    it('la somme des parts écrites vaut le prix du terrain', async () => {
      armerJoin();
      await service.joinOpenMatch('padel-arena-paris', 'res-1', 'joueur');

      const somme = prismaMock.reservationParticipant.update.mock.calls
        .reduce((acc: number, [args]: any[]) => acc + Number(args.data.share), 0);
      expect(somme).toBeCloseTo(25, 2);
    });

    it('un départ ne change pas la part des joueurs restants', async () => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([
        { start_time: future(48), resource_id: 'court-1', total_price: '25.00' },
      ] as any);
      prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: { format: 'double' },
      } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', userId: 'org', isOrganizer: true },
        { id: 'p-a', userId: 'a', isOrganizer: false },
        { id: 'p-b', userId: 'b', isOrganizer: false },
      ] as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);

      await service.removeOpenMatchPlayer('padel-arena-paris', 'res-1', 'b', 'b');

      const parts = Object.fromEntries(
        prismaMock.reservationParticipant.update.mock.calls
          .map(([args]: any[]) => [args.where.id, String(args.data.share)]),
      );
      expect(parts['p-a']).toBe('6.25');   // inchangé malgré le départ de b
      expect(parts['p-org']).toBe('18.75'); // l'organisateur réabsorbe la place vide
    });
  });

  describe('tenue de place au join', () => {
    const armer = () => {
      // Sans ce repli, `serializableTx` (qui appelle `prisma.$transaction(fn, ...)`) reçoit un
      // mock auto-généré qui ne rappelle jamais `fn` : aucune écriture n'aurait lieu. Même
      // câblage que `armerJoin` ci-dessus (« parts gelées sur la capacité »).
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([
        { status: 'CONFIRMED', visibility: 'PUBLIC', start_time: future(48), end_time: future(49.5),
          resource_id: 'court-1', total_price: '25.00' },
      ] as any);
      prismaMock.resource.findUnique.mockResolvedValue({
        clubId: 'club-demo', attributes: { format: 'double' },
        club: { offPeakHours: null, timezone: 'Europe/Paris' },
      } as any);
      prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: null } as any);
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', userId: 'org', isOrganizer: true, team: null, slot: null, user: { sex: null } },
      ] as any);
      prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p-new' } as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
    };

    it('règlement au club : aucune échéance, comportement historique', async () => {
      armer();
      await service.joinOpenMatch('padel-arena-paris', 'res-1', 'joueur', undefined, { settle: 'CLUB' });

      // Cast en `jest.Mock` : sinon TS type `data` d'après `ReservationParticipantCreateInput`
      // (paymentDeadline: Date | string | null), qui n'expose pas `.getTime()` sans narrowing —
      // même convention que la ligne 578 plus haut dans ce fichier.
      const data = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
      expect(data.paymentStatus).toBe('NONE');
      expect(data.paymentDeadline).toBeNull();
    });

    it('règlement en ligne : la place est tenue avec une échéance', async () => {
      armer();
      const avant = Date.now();
      await service.joinOpenMatch('padel-arena-paris', 'res-1', 'joueur', undefined, { settle: 'ONLINE' });

      const data = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
      expect(data.paymentStatus).toBe('DUE');
      expect(data.paymentDeadline.getTime()).toBeGreaterThan(avant);
      expect(data.paymentDeadline.getTime()).toBeLessThanOrEqual(avant + 16 * 60_000);
    });

    it('sans mode précisé, on règle au club (compatibilité des appelants existants)', async () => {
      armer();
      await service.joinOpenMatch('padel-arena-paris', 'res-1', 'joueur');

      const data = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0].data;
      expect(data.paymentStatus).toBe('NONE');
    });
  });

  describe('confirmParticipantPayment', () => {
    const armer = (paymentStatus: 'DUE' | 'PAID') => {
      // Sans ce repli, `serializableTx` (qui appelle `prisma.$transaction(fn, ...)`) reçoit un
      // mock auto-généré qui ne rappelle jamais `fn` : aucune écriture n'aurait lieu. Même
      // câblage que « tenue de place au join » plus haut dans ce fichier.
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.findUnique.mockResolvedValue({
        id: 'p-1', userId: 'joueur', paymentStatus, share: '6.25',
        reservation: { id: 'res-1', resource: { clubId: 'club-demo' } },
        user: { firstName: 'Joueur', lastName: 'Test' },
      } as any);
      prismaMock.reservationParticipant.updateMany.mockResolvedValue({ count: paymentStatus === 'DUE' ? 1 : 0 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
      jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
    };

    it('bascule DUE → PAID et enregistre un paiement attribué au joueur', async () => {
      armer('DUE');
      await service.confirmParticipantPayment('p-1', { stripePaymentIntentId: 'pi_1' });

      const [{ data }] = prismaMock.payment.create.mock.calls[0];
      expect(data).toEqual(expect.objectContaining({
        participantId: 'p-1', reservationId: 'res-1', clubId: 'club-demo',
        method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1',
      }));
      expect(String(data.amount)).toBe('6.25');
    });

    it('est idempotent : une seconde confirmation n’encaisse pas deux fois', async () => {
      armer('PAID');
      await service.confirmParticipantPayment('p-1', { stripePaymentIntentId: 'pi_1' });
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    // Le webhook Stripe (stripe-webhooks.ts) traite spécifiquement ce type d'erreur comme
    // terminal (200, pas de rejeu) via `instanceof` — ce test-ci vérifie seulement ce que la
    // méthode lève, pas comment l'appelant le traite.
    it('participant inconnu : lève ParticipantPaymentGoneError', async () => {
      prismaMock.reservationParticipant.findUnique.mockResolvedValue(null);
      await expect(service.confirmParticipantPayment('p-inconnu', { stripePaymentIntentId: 'pi_1' }))
        .rejects.toThrow(ParticipantPaymentGoneError);
      await expect(service.confirmParticipantPayment('p-inconnu', { stripePaymentIntentId: 'pi_1' }))
        .rejects.toThrow(/participant introuvable/i);
    });
  });

  // `confirmParticipantPayment` fait CONFIANCE à son appelant : elle n'est sûre que depuis le
  // webhook signé, où le participantId sort des metadata d'un PI déjà authentifié par Stripe.
  // Exposée telle quelle à une route joueur (ce qu'elle ÉTAIT), elle laissait n'importe quel
  // membre connecté marquer sa part — ou celle d'un tiers — payée avec une chaîne inventée. Ces
  // tests gardent le chemin CLIENT, qui doit tout revérifier auprès de Stripe (miroir exact de
  // `TournamentService.confirmRegistrationPaymentFromClient`).
  describe('confirmParticipantPaymentFromClient', () => {
    /** Part DUE de 6,25 €, participant "joueur", club avec compte Stripe connecté. */
    function mockDueParticipant(overrides: Record<string, unknown> = {}) {
      prismaMock.reservationParticipant.findUnique.mockResolvedValue({
        id: 'p-1', userId: 'joueur', share: '6.25', paymentStatus: 'DUE',
        reservation: { id: 'res-1', resource: { clubId: 'club-demo', club: { stripeAccountId: 'acct_1' } } },
        user: { firstName: 'Joueur', lastName: 'Test' },
        ...overrides,
      } as any);
    }

    /** PaymentIntent nominal : réussi, désignant p-1 chez club-demo, 6,25 € encaissés. */
    function mockRetrievedIntent(overrides: Record<string, unknown> = {}) {
      return jest.spyOn(StripeService.prototype, 'retrievePaymentIntent').mockResolvedValue({
        id: 'pi_1', status: 'succeeded', amount: 625, amount_received: 625,
        metadata: { participantId: 'p-1', clubId: 'club-demo' },
        ...overrides,
      } as any);
    }

    beforeEach(() => {
      jest.restoreAllMocks();
      jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
      prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as any);
    });

    it('refuse un identifiant de PaymentIntent inventé (jamais encaissé chez Stripe)', async () => {
      mockDueParticipant();
      jest.spyOn(StripeService.prototype, 'retrievePaymentIntent')
        .mockRejectedValue(new Error('No such payment_intent'));

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_inventé'))
        .rejects.toThrow();
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
      expect(prismaMock.reservationParticipant.updateMany).not.toHaveBeenCalled();
    });

    it('refuse un PaymentIntent non abouti', async () => {
      mockDueParticipant();
      mockRetrievedIntent({ status: 'requires_payment_method' });

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('NOT_PAYABLE');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    // Le cœur de la faille corrigée : un PaymentIntent réellement réussi, mais qui désigne une
    // AUTRE part, ne doit JAMAIS pouvoir valider celle-ci.
    it('refuse un PaymentIntent qui désigne un AUTRE participant', async () => {
      mockDueParticipant();
      mockRetrievedIntent({ metadata: { participantId: 'p-autre', clubId: 'club-demo' } });

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse un PaymentIntent encaissé sur un AUTRE club', async () => {
      mockDueParticipant();
      mockRetrievedIntent({ metadata: { participantId: 'p-1', clubId: 'club-autre' } });

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse un montant encaissé inférieur à la part due', async () => {
      mockDueParticipant();
      mockRetrievedIntent({ amount: 100, amount_received: 100 }); // 1 € pour une part à 6,25 €

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse de confirmer la part d un TIERS', async () => {
      mockDueParticipant();
      const retrieve = mockRetrievedIntent();

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'intrus', 'pi_1'))
        .rejects.toThrow('UNAUTHORIZED');
      expect(retrieve).not.toHaveBeenCalled();
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('refuse si le participant n existe plus (a quitté la partie)', async () => {
      prismaMock.reservationParticipant.findUnique.mockResolvedValue(null);
      const retrieve = mockRetrievedIntent();

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('PARTICIPANT_NOT_FOUND');
      expect(retrieve).not.toHaveBeenCalled();
    });

    it('refuse si le club n a pas de compte Stripe connecté (rien à vérifier)', async () => {
      mockDueParticipant({
        reservation: { id: 'res-1', resource: { clubId: 'club-demo', club: { stripeAccountId: null } } },
      });

      await expect(service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1'))
        .rejects.toThrow('STRIPE_NOT_CONFIGURED');
      expect(prismaMock.payment.create).not.toHaveBeenCalled();
    });

    it('accepte un PaymentIntent réellement encaissé pour cette part et l encaisse', async () => {
      mockDueParticipant();
      mockRetrievedIntent();

      await service.confirmParticipantPaymentFromClient('p-1', 'joueur', 'pi_1');

      expect(prismaMock.reservationParticipant.updateMany).toHaveBeenCalledWith({
        where: { id: 'p-1', paymentStatus: 'DUE' },
        data: { paymentStatus: 'PAID', paymentDeadline: null },
      });
      expect(prismaMock.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            participantId: 'p-1', reservationId: 'res-1', clubId: 'club-demo',
            method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1',
          }),
        }),
      );
    });
  });

  // Task 15 (`ada3e3f6`) livrait la méthode sans jamais l'exercer directement : les seuls tests
  // existants (`cleanup.job.test.ts`) la mockent entièrement et vérifient seulement que le cron
  // l'appelle avec le bon id. Même gap déjà rencontré et corrigé pour
  // `TournamentService.releaseExpiredRegistration` / `EventService.releaseExpiredRegistration`
  // (cf. leurs tests, « n'était testé nulle part pour son chemin complet ») — comblé ici.
  describe('releaseExpiredParticipant', () => {
    const dueParticipant = (overrides: Record<string, unknown> = {}) => ({
      id: 'p-expired', paymentStatus: 'DUE', isOrganizer: false,
      reservation: { id: 'm1', totalPrice: '24.00', resource: { attributes: { format: 'double' } } },
      ...overrides,
    });
    const armer = (participant: unknown) => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.reservationParticipant.findUnique.mockResolvedValue(participant as any);
      prismaMock.reservationParticipant.delete.mockResolvedValue({} as any);
      prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
    };

    it('supprime la place DUE expirée et gèle les parts restantes sur les 4 places (padel double)', async () => {
      armer(dueParticipant());
      prismaMock.reservationParticipant.findMany.mockResolvedValue([
        { id: 'p-org', isOrganizer: true },
        { id: 'p-remaining', isOrganizer: false },
      ] as any);

      await service.releaseExpiredParticipant('p-expired');

      expect(prismaMock.reservationParticipant.delete).toHaveBeenCalledWith({ where: { id: 'p-expired' } });
      // 24 € / 4 places = 6 € par place. org + 1 restant, org absorbe les 2 places vides libérées.
      const updates = (prismaMock.reservationParticipant.update as jest.Mock).mock.calls;
      const byId = Object.fromEntries(updates.map((c) => [c[0].where.id, Number(c[0].data.share)]));
      expect(byId).toEqual({ 'p-org': 18, 'p-remaining': 6 });
    });

    it('prévient les alertes horaires (place libérée), même best-effort que removeOpenMatchPlayer', async () => {
      armer(dueParticipant());
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p-org', isOrganizer: true }] as any);

      await service.releaseExpiredParticipant('p-expired');

      expect(matchAndNotifyMock).toHaveBeenCalledWith('m1');
    });

    it('course perdue : le participant a déjà payé (PAID) → no-op, rien de supprimé ni recalculé, pas de notif', async () => {
      armer(dueParticipant({ paymentStatus: 'PAID' }));

      await service.releaseExpiredParticipant('p-expired');

      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
      expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalled();
      expect(matchAndNotifyMock).not.toHaveBeenCalled();
    });

    it('garde défensive : un participant isOrganizer n’est jamais supprimé même signalé DUE', async () => {
      armer(dueParticipant({ isOrganizer: true }));

      await service.releaseExpiredParticipant('p-expired');

      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
      expect(prismaMock.reservationParticipant.update).not.toHaveBeenCalled();
      expect(matchAndNotifyMock).not.toHaveBeenCalled();
    });

    it('participant introuvable (déjà retiré entre-temps) : no-op silencieux, pas d’erreur', async () => {
      armer(null);

      await expect(service.releaseExpiredParticipant('p-gone')).resolves.toBeUndefined();
      expect(prismaMock.reservationParticipant.delete).not.toHaveBeenCalled();
      expect(matchAndNotifyMock).not.toHaveBeenCalled();
    });

    it('répond sans attendre le matcheur d’alertes (fire-and-forget)', async () => {
      armer(dueParticipant());
      prismaMock.reservationParticipant.findMany.mockResolvedValue([{ id: 'p-org', isOrganizer: true }] as any);
      // Le matcheur ne se résout jamais : si la méthode l'attendait, ce test « pendrait ».
      matchAndNotifyMock.mockImplementation(() => new Promise(() => {}));

      await expect(service.releaseExpiredParticipant('p-expired')).resolves.toBeUndefined();
    });
  });

  describe('pricePerPlayer', () => {
    it('expose le prix par place, pas le prix du terrain', async () => {
      prismaMock.reservation.findMany.mockResolvedValue([
        {
          id: 'm1', startTime: future(48), endTime: future(49), totalPrice: '25.00',
          competitive: true, matchGender: null, targetLevelMin: null, targetLevelMax: null,
          resource: { id: 'court-1', name: 'Court 1', attributes: { format: 'double' },
            clubSport: { sport: { key: 'padel', name: 'Padel' } } },
          participants: [
            { userId: 'org', isOrganizer: true, team: null, slot: null,
              user: { firstName: 'Org', lastName: 'A', avatarUrl: null, pseudo: null } },
          ],
          openMatchMessages: [], _count: { openMatchMessages: 0 },
        },
      ] as any);

      const [match] = await service.listOpenMatches('padel-arena-paris', 'org');
      expect(match.pricePerPlayer).toBe('6.25');
    });
  });
});

describe('OpenMatchService - placement par cote declare (spec 2026-08-15)', () => {
  let service: OpenMatchService;
  const lockRow = () =>
    (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([{
      id: 'm1', status: 'CONFIRMED', visibility: 'PUBLIC',
      start_time: new Date(Date.now() + 48 * 3_600_000), end_time: new Date(Date.now() + 49.5 * 3_600_000),
      resource_id: 'court-1', total_price: '24',
    }]);
  const happyTx = () => prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  const resource = (sportKey = 'padel') =>
    prismaMock.resource.findUnique.mockResolvedValue({
      clubId: 'club-demo', attributes: { format: 'double' },
      clubSport: { sport: { key: sportKey } },
      club: { offPeakHours: null, timezone: 'Europe/Paris' },
    } as any);

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OpenMatchService();
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE', levelSystemEnabled: true } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.reservationParticipant.create.mockResolvedValue({ id: 'p3' } as any);
    prismaMock.reservationParticipant.update.mockResolvedValue({} as any);
    prismaMock.reservation.findUnique.mockResolvedValue({ matchGender: null } as any);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0, refundedAmount: 0 } } as any);
  });

  it('place le joueur qui rejoint sans cible selon son cote declare', async () => {
    // L organisateur occupe l equipe 1 place G. Le joueur qui rejoint declare LEFT : sa gauche
    // est prise dans l equipe 1, il complete donc l equipe 1 en D (slot 1).
    happyTx(); lockRow(); resource();
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: null } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ playingSide: 'LEFT' } as any);

    await service.joinOpenMatch('club-demo', 'm1', 'user-3');

    expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ team: 1, slot: 1 }),
    }));
  });

  it('sert le cote declare quand il est libre', async () => {
    happyTx(); lockRow(); resource();
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 1, user: { sex: null } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ playingSide: 'LEFT' } as any);

    await service.joinOpenMatch('club-demo', 'm1', 'user-3');

    expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ team: 1, slot: 0 }),
    }));
  });

  it('la place tapee l emporte toujours sur le cote declare', async () => {
    happyTx(); lockRow(); resource();
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true, team: 1, slot: 0, user: { sex: null } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ playingSide: 'LEFT' } as any);

    await service.joinOpenMatch('club-demo', 'm1', 'user-3', { team: 2, slot: 1 });

    expect(prismaMock.reservationParticipant.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ team: 2, slot: 1 }),
    }));
  });

  it('ne place rien hors padel', async () => {
    happyTx(); lockRow(); resource('tennis');
    prismaMock.reservationParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'org', isOrganizer: true, team: null, slot: null, user: { sex: null } },
    ] as any);
    prismaMock.user.findUnique.mockResolvedValue({ playingSide: 'LEFT' } as any);

    await service.joinOpenMatch('club-demo', 'm1', 'user-3');

    const arg = (prismaMock.reservationParticipant.create as jest.Mock).mock.calls[0][0];
    expect(arg.data.slot).toBeUndefined();
    expect(arg.data.team).toBeUndefined();
  });
});
