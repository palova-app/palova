import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { TournamentService } from '../tournament.service';
import { LEGAL_SOCLE_WHERE } from '../../club/legalSocle';
import {
  notifyTournamentRegistration,
  notifyTournamentCancellation,
  notifyTournamentPromotion,
  notifyTournamentReplacement,
  notifyTournamentMoved,
} from '../../../email/notifications';
import { PackageService } from '../../caisse/package.service';
import { StripeService } from '../../caisse/stripe.service';
import { RefundService } from '../../caisse/refund.service';
import { groupChatService } from '../../chat/groupChat.service';

// Pas d'envoi d'email réel pendant les tests : la couche notifications est mockée.
jest.mock('../../../email/notifications');
// Synchro best-effort du groupe de chat : mockée pour tout le fichier (les 6 méthodes wired
// l'appellent désormais inconditionnellement). Les 4 fonctions DOIVENT résoudre une Promise
// (pas un simple jest.fn() qui renvoie undefined) car le code de prod fait
// `groupChatService.syncX(...).catch(...)` — un retour undefined ferait planter TOUT test qui
// exerce adminPromoteRegistration/adminRemoveRegistration/updateTournament/declareForfeit/
// replacePlayer/pairFromBench, même les tests pré-existants qui n'ont rien à voir avec le chat.
jest.mock('../../chat/groupChat.service', () => ({
  groupChatService: {
    syncPromotion: jest.fn().mockResolvedValue(undefined),
    syncRemoval: jest.fn().mockResolvedValue(undefined),
    syncCancellation: jest.fn().mockResolvedValue(undefined),
    syncHost: jest.fn().mockResolvedValue(undefined),
  },
}));

const releaseCourtBlocksMock = jest.fn().mockResolvedValue({ released: 0 });
jest.mock('../../reservation/courtBlock.service', () => ({
  courtBlockService: { releaseCourtBlocks: (...a: unknown[]) => releaseCourtBlocksMock(...a) },
}));

/** Liste FFT de test : le joueur « Prénom paul » lié à la ligne `nom|paul`, au rang voulu. */
function mockFft(ranks: Record<string, { rank: number; confirmed: boolean }>) {
  prismaMock.fftRankingImport.findFirst.mockResolvedValue({ id: 'imp', month: '2026-12' } as any);
  prismaMock.user.findMany.mockResolvedValue(Object.entries(ranks).map(([id, r]) => ({
    id, sex: 'MALE', firstName: 'Paul', lastName: id, fftRejections: [],
    fftLink: r.confirmed ? { sex: 'MALE', nameKey: `${id}|paul`, league: 'OCCITANIE', confirmedBy: 'PLAYER' } : null,
  })) as any);
  prismaMock.fftRankingEntry.findMany.mockResolvedValue(Object.entries(ranks).map(([id, r]) => ({
    rank: r.rank, nameKey: `${id}|paul`, league: 'OCCITANIE',
  })) as any);
}
const PADEL = { sport: { key: 'padel' } };

const FUTURE = new Date(Date.now() + 86_400_000); // +24h

function tournament(overrides: Record<string, unknown> = {}) {
  return { id: 't1', clubId: 'club-demo', gender: 'MEN', openToWomen: true, status: 'PUBLISHED', registrationDeadline: FUTURE, maxTeams: 8, requirePrepayment: false, entryFee: null, ...overrides };
}

/** Mocke l'éligibilité (membre ACTIVE + tél + licence + sexe) d'un binôme aux sexes choisis. */
function mockEligibleWithSexes(captainSex: 'MALE' | 'FEMALE', partnerSex: 'MALE' | 'FEMALE') {
  mockEligibleHappyPath();
  prismaMock.user.findUnique.mockImplementation((args: any) => {
    if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: captainSex, phone: '0600000001' }) as any;
    if (args.where.id === 'partner') return Promise.resolve({ id: 'partner', sex: partnerSex, phone: '0600000002' }) as any;
    return Promise.resolve(null) as any;
  });
}

/** Configure le chemin nominal d'éligibilité (2 hommes membres ACTIVE, tél + licence + sexe OK). */
function mockEligibleHappyPath() {
  prismaMock.user.findUnique.mockImplementation((args: any) => {
    if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: 'MALE', phone: '0600000001' }) as any;
    if (args.where.id === 'partner') return Promise.resolve({ id: 'partner', sex: 'MALE', phone: '0600000002' }) as any;
    return Promise.resolve(null) as any;
  });
  prismaMock.clubMembership.findUnique.mockImplementation((args: any) => {
    const uid = args.where.userId_clubId.userId;
    return Promise.resolve({ status: 'ACTIVE', membershipNo: uid === 'captain' ? 'LIC-1' : 'LIC-2' }) as any;
  });
  prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.$queryRaw.mockResolvedValue([] as any);
}

describe('TournamentService.register', () => {
  let service: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); service = new TournamentService(); });

  it('crée une inscription CONFIRMED quand il reste des places', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: 8 }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(3 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    const result = await service.register('t1', 'captain', 'partner');

    expect(prismaMock.tournamentRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tournamentId: 't1', captainUserId: 'captain', partnerUserId: 'partner', status: 'CONFIRMED' }) }),
    );
    expect(result.registration.status).toBe('CONFIRMED');
  });

  it('pose le rang FFT confirmé et le poids, sans que personne ne saisisse rien', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ clubSport: PADEL }) as any);
    mockEligibleHappyPath();
    mockFft({ captain: { rank: 35831, confirmed: true }, partner: { rank: 54928, confirmed: true } });
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);
    await service.register('t1', 'captain', 'partner');
    expect((prismaMock.tournamentRegistration.create.mock.calls[0][0] as any).data)
      .toMatchObject({ captainRankPoints: 35831, partnerRankPoints: 54928, seedWeight: 90759 });
  });

  it('n’écrit JAMAIS un rang trouvé par le nom seul', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ clubSport: PADEL }) as any);
    mockEligibleHappyPath();
    mockFft({ captain: { rank: 35831, confirmed: true }, partner: { rank: 54928, confirmed: false } });
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);
    await service.register('t1', 'captain', 'partner');
    expect((prismaMock.tournamentRegistration.create.mock.calls[0][0] as any).data)
      .toMatchObject({ captainRankPoints: 35831, partnerRankPoints: null, seedWeight: null });
  });

  it('place en WAITLISTED quand le tournoi est complet', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: 8 }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(8 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);

    await service.register('t1', 'captain', 'partner');

    expect(prismaMock.tournamentRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'WAITLISTED' }) }),
    );
  });

  it('CONFIRMED sans limite de places (maxTeams null)', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: null }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(999 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    await service.register('t1', 'captain', 'partner');

    expect(prismaMock.tournamentRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED' }) }),
    );
  });

  it('lève TOURNAMENT_NOT_OPEN si le tournoi est DRAFT', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ status: 'DRAFT' }) as any);
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('TOURNAMENT_NOT_OPEN');
  });

  it('lève REGISTRATION_CLOSED après la deadline', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ registrationDeadline: new Date(Date.now() - 1000) }) as any);
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('REGISTRATION_CLOSED');
  });

  it('lève PARTNER_NOT_FOUND si le coéquipier n a pas de compte', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    prismaMock.user.findUnique.mockImplementation((args: any) =>
      (args.where.id === 'captain' ? Promise.resolve({ id: 'captain', sex: 'MALE', phone: '0600' }) : Promise.resolve(null)) as any);
    await expect(service.register('t1', 'captain', 'ghost')).rejects.toThrow('PARTNER_NOT_FOUND');
  });

  it('lève PARTNER_IS_SELF si le coéquipier est le capitaine lui-même', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    await expect(service.register('t1', 'captain', 'captain')).rejects.toThrow('PARTNER_IS_SELF');
  });

  it('lève MEMBERSHIP_REQUIRED si le coéquipier n est pas membre', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    prismaMock.user.findUnique.mockImplementation((args: any) => {
      if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: 'MALE', phone: '0600' }) as any;
      if (args.where.id === 'partner') return Promise.resolve({ id: 'partner', sex: 'MALE', phone: '0601' }) as any;
      return Promise.resolve(null) as any;
    });
    prismaMock.clubMembership.findUnique.mockImplementation((args: any) =>
      (args.where.userId_clubId.userId === 'captain' ? Promise.resolve({ status: 'ACTIVE', membershipNo: 'L1' }) : Promise.resolve(null)) as any);
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('lève LICENSE_REQUIRED si une licence manque', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    mockEligibleHappyPath();
    prismaMock.clubMembership.findUnique.mockImplementation((args: any) =>
      (args.where.userId_clubId.userId === 'captain' ? Promise.resolve({ status: 'ACTIVE', membershipNo: 'L1' }) : Promise.resolve({ status: 'ACTIVE', membershipNo: null })) as any);
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('LICENSE_REQUIRED');
  });

  it('lève SEX_REQUIRED si le sexe d un joueur est absent', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    mockEligibleHappyPath();
    prismaMock.user.findUnique.mockImplementation((args: any) => {
      if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: null, phone: '0600' }) as any;
      if (args.where.id === 'partner') return Promise.resolve({ id: 'partner', sex: 'MALE', phone: '0601' }) as any;
      return Promise.resolve(null) as any;
    });
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('SEX_REQUIRED');
  });

  it('lève GENDER_MISMATCH si un tournoi Mixte reçoit 2 hommes', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ gender: 'MIXED' }) as any);
    mockEligibleHappyPath(); // 2 MALE
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('GENDER_MISMATCH');
  });

  it('Messieurs ouvert aux femmes : accepte un binôme 1 homme + 1 femme', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ gender: 'MEN', openToWomen: true }) as any);
    mockEligibleWithSexes('MALE', 'FEMALE');
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    await expect(service.register('t1', 'captain', 'partner')).resolves.toMatchObject({ registration: { status: 'CONFIRMED' } });
  });

  it('Messieurs ouvert aux femmes : accepte un binôme de 2 femmes', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ gender: 'MEN', openToWomen: true }) as any);
    mockEligibleWithSexes('FEMALE', 'FEMALE');
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    await expect(service.register('t1', 'captain', 'partner')).resolves.toMatchObject({ registration: { status: 'CONFIRMED' } });
  });

  it('Messieurs NON ouvert aux femmes : refuse un binôme mixte (GENDER_MISMATCH)', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ gender: 'MEN', openToWomen: false }) as any);
    mockEligibleWithSexes('MALE', 'FEMALE');
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('GENDER_MISMATCH');
  });

  it('lève ALREADY_REGISTERED si un joueur est déjà engagé', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r-existing' } as any);
    await expect(service.register('t1', 'captain', 'partner')).rejects.toThrow('ALREADY_REGISTERED');
  });

  it('épreuve payante + place dispo → CONFIRMED + DUE + paymentDeadline, mode payment, pas de notif', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: 8, requirePrepayment: true, entryFee: 12 }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(3 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE' } as any);

    const res = await service.register('t1', 'captain', 'partner');

    expect(prismaMock.tournamentRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'DUE', paymentDeadline: expect.any(Date) }) }),
    );
    expect(res.payment).toEqual({ mode: 'payment' });
    expect(notifyTournamentRegistration).not.toHaveBeenCalled();
  });

  it("épreuve payante + complet → WAITLISTED + DUE (deadline null), mode setup, notif liste d'attente", async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: 8, requirePrepayment: true, entryFee: 12 }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(8 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'WAITLISTED', paymentStatus: 'DUE' } as any);

    const res = await service.register('t1', 'captain', 'partner');

    expect(prismaMock.tournamentRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'WAITLISTED', paymentStatus: 'DUE', paymentDeadline: null }) }),
    );
    expect(res.payment).toEqual({ mode: 'setup' });
    expect(notifyTournamentRegistration).toHaveBeenCalledWith('r1');
  });

  it('épreuve gratuite → payment null, notif immédiate (comportement actuel)', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ maxTeams: 8 }) as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);

    const res = await service.register('t1', 'captain', 'partner');
    expect(res.payment).toBeNull();
    expect(notifyTournamentRegistration).toHaveBeenCalledWith('r1');
  });
});

describe('TournamentService.changePartner / cancelRegistration', () => {
  let service: TournamentService;
  beforeEach(() => { service = new TournamentService(); });

  it('change de coéquipier sans toucher au statut ; la paire redevient à prévenir', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ clubSport: PADEL }) as any);
    mockFft({ newp: { rank: 2000, confirmed: true } });
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({
        id: 'reg-1', partnerUserId: 'oldp', captainRankPoints: 1000, captain: { id: 'captain', email: 'c@x.fr', firstName: 'Cap', lastName: 'Un' },
        partner: { id: 'oldp', email: 'o@x.fr', firstName: 'Old', lastName: 'Deux' },
      } as any) // recherche de l'inscription du capitaine
      .mockResolvedValueOnce(null as any);            // pas de doublon
    // éligibilité du nouveau partenaire (2 hommes)
    prismaMock.user.findUnique.mockImplementation((args: any) => {
      if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: 'MALE', phone: '0600' }) as any;
      if (args.where.id === 'newp') return Promise.resolve({ id: 'newp', sex: 'MALE', phone: '0602' }) as any;
      return Promise.resolve(null) as any;
    });
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', membershipNo: 'L' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-1', partnerUserId: 'newp' } as any);

    await service.changePartner('t1', 'captain', 'newp');

    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'reg-1' },
      // Le rang de l'ancien coéquipier est remplacé par celui du nouveau.
      data: { partnerUserId: 'newp', partnerRankPoints: 2000, seedWeight: 3000, convocationSentFor: null, participationAnswer: null },
      omit: { convocationAt: true }, // le brouillon du J/A ne sort pas vers un joueur
    });
    expect(notifyTournamentReplacement).toHaveBeenCalledWith(expect.objectContaining({
      removedPlayer: expect.objectContaining({ id: 'oldp' }), remainingPlayerName: 'Cap Un',
    }));
    expect(notifyTournamentRegistration).toHaveBeenCalledWith('reg-1', { newUserId: 'newp', removedName: 'Old Deux', byCaptain: true });
  });

  it('changePartner respecte « ouvert aux femmes » : nouveau coéquipier femme accepté', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ gender: 'MEN', openToWomen: true }) as any);
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'reg-1' } as any) // inscription du capitaine
      .mockResolvedValueOnce(null as any);            // pas de doublon
    prismaMock.user.findUnique.mockImplementation((args: any) => {
      if (args.where.id === 'captain') return Promise.resolve({ id: 'captain', sex: 'MALE', phone: '0600' }) as any;
      if (args.where.id === 'newp') return Promise.resolve({ id: 'newp', sex: 'FEMALE', phone: '0602' }) as any;
      return Promise.resolve(null) as any;
    });
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', membershipNo: 'L' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-1', partnerUserId: 'newp' } as any);

    await expect(service.changePartner('t1', 'captain', 'newp')).resolves.toMatchObject({ partnerUserId: 'newp' });
  });

  it('lève REGISTRATION_LOCKED si on modifie après la deadline', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ registrationDeadline: new Date(Date.now() - 1000) }) as any);
    await expect(service.changePartner('t1', 'captain', 'newp')).rejects.toThrow('REGISTRATION_LOCKED');
  });

  it('annule et promeut le 1er WAITLISTED quand une place CONFIRMED se libère', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE } as any);
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'reg-confirmed', status: 'CONFIRMED' } as any) // l'inscription du capitaine
      .mockResolvedValueOnce({ id: 'reg-waiting' } as any);                        // le 1er en attente
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-confirmed', status: 'CANCELLED' } as any);

    await service.cancelRegistration('t1', 'captain');

    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'reg-confirmed' },
      data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
    });
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'reg-waiting' },
      data: { status: 'CONFIRMED' },
    });
  });

  it('ne promeut personne si l inscription annulée était WAITLISTED', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValueOnce({ id: 'reg-w', status: 'WAITLISTED' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-w', status: 'CANCELLED' } as any);

    await service.cancelRegistration('t1', 'captain');

    // une seule update (la mise en CANCELLED), pas de promotion
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledTimes(1);
  });

  it('lève REGISTRATION_NOT_FOUND si le capitaine n a pas d inscription active', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValueOnce(null as any);
    await expect(service.cancelRegistration('t1', 'captain')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });
});

describe('TournamentService — admin & lectures', () => {
  let service: TournamentService;
  beforeEach(() => { service = new TournamentService(); });

  it('createTournament refuse un genre invalide', async () => {
    await expect(service.createTournament('club-demo', {
      clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'XXX' as any,
      startTime: FUTURE, registrationDeadline: FUTURE,
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('createTournament refuse un format de score invalide', async () => {
    await expect(service.createTournament('club-demo', {
      clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN',
      scoreFormat: 'BEST_OF_5' as any,
      startTime: FUTURE, registrationDeadline: FUTURE,
    })).rejects.toThrow('SCORE_FORMAT_INVALID');
  });

  it('createTournament refuse un clubSport d un autre club', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue(null as any);
    await expect(service.createTournament('club-demo', {
      clubSportId: 'cs-autre', name: 'Open', category: 'P100', gender: 'MEN',
      startTime: FUTURE, registrationDeadline: FUTURE,
    })).rejects.toThrow('CLUB_SPORT_NOT_FOUND');
  });

  it('createTournament crée avec entryFee en Decimal et maxTeams entier', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
    await service.createTournament('club-demo', {
      clubSportId: 'cs1', name: '  Open P100  ', category: 'P100', gender: 'MIXED',
      startTime: FUTURE, registrationDeadline: FUTURE, maxTeams: 16, entryFee: 20,
    });
    const arg = (prismaMock.tournament.create as jest.Mock).mock.calls[0][0];
    expect(arg.data.name).toBe('Open P100');
    expect(arg.data.maxTeams).toBe(16);
    expect(arg.data.gender).toBe('MIXED');
  });

  it('createTournament enregistre openToWomen', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
    await service.createTournament('club-demo', {
      clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN',
      startTime: FUTURE, registrationDeadline: FUTURE, openToWomen: false,
    } as any);
    const arg = (prismaMock.tournament.create as jest.Mock).mock.calls[0][0];
    expect(arg.data.openToWomen).toBe(false);
  });

  // Le réglage par défaut du J/A (« quand les joueurs voient les paires ») est RECOPIÉ sur le
  // tournoi à sa désignation — à la création comme plus tard, jamais par-dessus un choix fait.
  describe('le réglage par défaut du J/A sur la liste des paires', () => {
    const jaMembership = (pv: string | null) =>
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true, refereeTournamentDefaults: pv == null ? null : { pairsVisibility: pv } } as any);

    it('créé avec un J/A : le tournoi prend son réglage', async () => {
      prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
      prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
      jaMembership('NEVER');
      await service.createTournament('club-demo', {
        clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN',
        startTime: FUTURE, registrationDeadline: FUTURE, refereeUserId: 'ja-1',
      });
      expect((prismaMock.tournament.create as jest.Mock).mock.calls[0][0].data.pairsVisibility).toBe('NEVER');
    });

    it('créé sans J/A, ou J/A sans réglage : rien n’est posé (défaut du registre)', async () => {
      prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
      prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
      jaMembership(null);
      await service.createTournament('club-demo', {
        clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN',
        startTime: FUTURE, registrationDeadline: FUTURE, refereeUserId: 'ja-1',
      });
      expect((prismaMock.tournament.create as jest.Mock).mock.calls[0][0].data).not.toHaveProperty('pairsVisibility');
    });

    it('J/A désigné plus tard : son réglage s’applique si rien n’était tranché', async () => {
      prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'DRAFT', entryFee: 0, requirePrepayment: false, refereeUserId: null, pairsVisibility: null, drawVisibility: null, palette: null, showRankPoints: null, groupChatAnnounceOnly: null } as any);
      prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
      jaMembership('DAY_OF');
      await service.updateTournament('t1', 'club-demo', { refereeUserId: 'ja-1' });
      expect((prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data.pairsVisibility).toBe('DAY_OF');
    });

    it('J/A désigné plus tard : jamais par-dessus un choix déjà fait', async () => {
      prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'DRAFT', entryFee: 0, requirePrepayment: false, refereeUserId: null, pairsVisibility: 'OPEN', drawVisibility: null, palette: null, showRankPoints: null, groupChatAnnounceOnly: null } as any);
      prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
      jaMembership('NEVER');
      await service.updateTournament('t1', 'club-demo', { refereeUserId: 'ja-1' });
      expect((prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data).not.toHaveProperty('pairsVisibility');
    });

    it('setRefereeDefaults refuse une valeur illisible', async () => {
      jaMembership(null);
      await expect(service.setRefereeDefaults('club-demo', 'ja-1', { pairsVisibility: 'BOF' })).rejects.toThrow('VALIDATION_ERROR');
    });

    it('à la création, la saisie gagne sur le défaut du J/A (format, groupe)', async () => {
      prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
      prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true,
        refereeTournamentDefaults: { scoreFormat: 'F', groupChat: false, showRankPoints: false } } as any);
      await service.createTournament('club-demo', {
        clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN',
        startTime: FUTURE, registrationDeadline: FUTURE, refereeUserId: 'ja-1', scoreFormat: 'B1',
      } as any);
      const data = (prismaMock.tournament.create as jest.Mock).mock.calls[0][0].data;
      expect(data.scoreFormat).toBe('B1');
      expect(data.groupChatEnabled).toBe(false);
      expect(data.showRankPoints).toBe(false);
    });

    it('classements cachés : retirés de la liste publique, gardés pour le J/A', async () => {
      prismaMock.tournament.findUnique.mockResolvedValue({
        status: 'PUBLISHED', drawStatus: 'NONE', drawConfig: null, clubId: 'club-1', refereeUserId: 'ja-1',
        startTime: FUTURE, pairsVisibility: 'OPEN', showRankPoints: false, clubSport: { sport: { key: 'padel' } },
      } as any);
      prismaMock.tournamentRegistration.findMany.mockResolvedValue([{
        id: 'r1', status: 'CONFIRMED', captainUserId: 'a', partnerUserId: 'b', seedWeight: 7000,
        captainRankPoints: 4000, partnerRankPoints: 3000, createdAt: new Date(),
        captain: { firstName: 'A', lastName: 'A', avatarUrl: null }, partner: { firstName: 'B', lastName: 'B', avatarUrl: null },
      }] as any);
      prismaMock.clubMember.findFirst.mockResolvedValue(null as any);
      prismaMock.sport.findUnique.mockResolvedValue({ id: 'sp' } as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);
      const [pub] = await service.listParticipants('t1', 'joueur');
      expect(pub).toMatchObject({ seedWeight: null, captainRankPoints: null, partnerRankPoints: null });
      const [ja] = await service.listParticipants('t1', 'ja-1');
      expect(ja).toMatchObject({ seedWeight: 7000, captainRankPoints: 4000 });
    });
  });

  it('deleteTournament refuse si des inscriptions actives existent', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1' } as any);
    prismaMock.tournamentRegistration.count.mockResolvedValue(2 as any);
    await expect(service.deleteTournament('t1', 'club-demo')).rejects.toThrow('HAS_REGISTRATIONS');
  });

  it('listPublicByClubSlug attache les compteurs de places', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.tournament.findMany.mockResolvedValue([{ id: 't1' }, { id: 't2' }] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([
      { tournamentId: 't1', status: 'CONFIRMED', _count: { _all: 5 } },
      { tournamentId: 't1', status: 'WAITLISTED', _count: { _all: 2 } },
    ]);

    const result = await service.listPublicByClubSlug('club-demo');

    expect(result[0]).toMatchObject({ id: 't1', confirmedCount: 5, waitlistCount: 2 });
    expect(result[1]).toMatchObject({ id: 't2', confirmedCount: 0, waitlistCount: 0 });
  });

  it('listPublicByClubSlug expose le sport (aplati depuis clubSport)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.tournament.findMany.mockResolvedValue([
      { id: 't1', clubSport: { sport: { key: 'padel', name: 'Padel' } } },
    ] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([]);

    const [t] = await service.listPublicByClubSlug('club-demo');

    expect(t.sport).toEqual({ key: 'padel', name: 'Padel' });
    expect((t as Record<string, unknown>).clubSport).toBeUndefined(); // aplati, pas de fuite de forme
  });

  it("listUserRegistrations n'expose que le téléphone du membre connecté", async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      { id: 'r1', captainUserId: 'cap', partnerUserId: 'par',
        tournament: { clubId: 'club-demo', club: { slug: 'demo' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
        captain: { id: 'cap', firstName: 'A', lastName: 'A', email: 'a@x', phone: '0600' },
        partner: { id: 'par', firstName: 'B', lastName: 'B', email: 'b@x', phone: '0601' } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([
      { userId: 'cap', clubId: 'club-demo', membershipNo: 'LIC-CAP' },
      { userId: 'par', clubId: 'club-demo', membershipNo: 'LIC-PAR' },
    ] as any);

    const [reg] = await service.listUserRegistrations('cap');

    expect(reg.captain.phone).toBe('0600');   // 'cap' est le membre connecté
    expect(reg.partner.phone).toBeNull();      // tél du coéquipier masqué
    expect(reg.captainLicense).toBe('LIC-CAP');
    expect(reg.partnerLicense).toBe('LIC-PAR');
    expect(reg.tournament.sport).toEqual({ key: 'padel', name: 'Padel' });
  });

  it('listUserRegistrations rend l’heure ANNONCÉE, jamais le brouillon du J/A', async () => {
    const annoncee = new Date('2099-12-23T17:00:00Z');
    const row = (id: string, status: string) => ({
      id, status, captainUserId: 'cap', partnerUserId: 'par',
      convocationAt: new Date('2099-12-23T19:00:00Z'), convocationSentFor: annoncee,
      tournament: { clubId: 'club-demo', club: { slug: 'demo' }, clubSport: null },
      captain: { id: 'cap', phone: null }, partner: { id: 'par', phone: null },
    });
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([row('r1', 'CONFIRMED'), row('r2', 'WAITLISTED')] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    const [confirmed, waiting] = await service.listUserRegistrations('cap');
    expect(confirmed.convocation).toEqual(annoncee);
    expect(waiting.convocation).toBeNull();
    expect(confirmed).not.toHaveProperty('convocationAt');
    expect(confirmed).not.toHaveProperty('convocationSentFor');
  });

  it.each([['déplacé', '2099-07-13T07:00:00.000Z', 1], ['inchangé', '2099-07-12T07:00:00.000Z', 0]])(
    'tournoi %s : convocations effacées seulement si le début bouge', async (_l, startTime, calls) => {
      prismaMock.tournament.findFirst.mockResolvedValue({
        id: 't1', status: 'PUBLISHED', startTime: new Date('2099-07-12T07:00:00.000Z'), entryFee: null, requirePrepayment: false,
      } as any);
      prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
      prismaMock.tournamentRegistration.updateMany.mockClear();
      await service.updateTournament('t1', 'club-demo', { startTime });
      expect(prismaMock.tournamentRegistration.updateMany).toHaveBeenCalledTimes(calls);
      if (calls) expect(prismaMock.tournamentRegistration.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { convocationAt: null, convocationSentFor: null, participationAnswer: null, participationAnsweredAt: null } }));
    });

  it.each([
    ['publié et déplacé', 'PUBLISHED', { startTime: '2099-07-13T07:00:00.000Z' }, 1],
    ['horaire inchangé', 'PUBLISHED', { startTime: '2099-07-12T07:00:00.000Z' }, 0],
    ['brouillon', 'DRAFT', { startTime: '2099-07-13T07:00:00.000Z' }, 0],
    ['annulé en même temps', 'PUBLISHED', { startTime: '2099-07-13T07:00:00.000Z', status: 'CANCELLED' }, 0],
    ['nouvelle date déjà passée', 'PUBLISHED', { startTime: '2020-07-13T07:00:00.000Z' }, 0],
  ])('mail « change d’horaire » : %s', async (_l, status, input, calls) => {
    const before = new Date('2099-07-12T07:00:00.000Z');
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status, startTime: before, entryFee: null, requirePrepayment: false } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);
    (notifyTournamentMoved as jest.Mock).mockClear();
    await service.updateTournament('t1', 'club-demo', input as any);
    expect(notifyTournamentMoved).toHaveBeenCalledTimes(calls);
    if (calls) expect(notifyTournamentMoved).toHaveBeenCalledWith('t1', before);
  });

  it('listUserRegistrations demande accentColor du club (marqueur multi-clubs)', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      { id: 'r1', captainUserId: 'cap', partnerUserId: 'par',
        tournament: { clubId: 'club-demo', club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#5e93da' }, clubSport: null },
        captain: { id: 'cap', firstName: 'A', lastName: 'A', email: 'a@x', phone: '0600' },
        partner: { id: 'par', firstName: 'B', lastName: 'B', email: 'b@x', phone: '0601' } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);

    const [reg] = await service.listUserRegistrations('cap');

    expect((reg.tournament.club as any).accentColor).toBe('#5e93da');
    const calls = (prismaMock.tournamentRegistration.findMany as jest.Mock).mock.calls;
    const args = calls[calls.length - 1][0] as any;
    expect(args.include.tournament.select.club.select.accentColor).toBe(true);
  });

  it('listParticipants masque un tournoi DRAFT', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ status: 'DRAFT' } as any);
    await expect(service.listParticipants('t1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  describe('listParticipants — paires cachées jusqu’au jour J (DAY_OF)', () => {
    const hidden = {
      status: 'PUBLISHED', clubId: 'club-1', refereeUserId: 'ja-1', drawStatus: 'NONE',
      pairsVisibility: 'DAY_OF', startTime: new Date(Date.now() + 86_400_000),
      clubSport: { sport: { key: 'padel' } },
    };
    beforeEach(() => {
      prismaMock.tournament.findUnique.mockResolvedValue(hidden as any);
      prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);
      prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    });

    it('anonyme : liste VIDE, sans même lire les inscriptions', async () => {
      await expect(service.listParticipants('t1', null)).resolves.toEqual([]);
      expect(prismaMock.tournamentRegistration.findMany).not.toHaveBeenCalled();
    });

    it('inscrit : sa paire seulement (filtre dans la requête, pas après)', async () => {
      prismaMock.clubMember.findFirst.mockResolvedValue(null);
      await service.listParticipants('t1', 'joueur-1');
      const where = (prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any).where;
      expect(where.OR).toEqual([{ captainUserId: 'joueur-1' }, { partnerUserId: 'joueur-1' }]);
    });

    it('le J/A et l’équipe du club voient tout', async () => {
      await service.listParticipants('t1', 'ja-1');
      expect((prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any).where.OR).toBeUndefined();
      jest.clearAllMocks();
      prismaMock.tournament.findUnique.mockResolvedValue(hidden as any);
      prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);
      prismaMock.clubMember.findFirst.mockResolvedValue({ id: 'm1' } as any);
      await service.listParticipants('t1', 'staff-1');
      expect((prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any).where.OR).toBeUndefined();
    });
  });

  it('listParticipants renvoie les binômes actifs (noms + avatar)', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: { sport: { key: 'padel' } } } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', captainUserId: 'cap1', partnerUserId: 'par1', captain: { firstName: 'A', lastName: 'A', avatarUrl: '/uploads/avatars/a.jpg' }, partner: { firstName: 'B', lastName: 'B', avatarUrl: null } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    const res = await service.listParticipants('t1');
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ status: 'CONFIRMED', captain: { firstName: 'A', avatarUrl: '/uploads/avatars/a.jpg' }, partner: { avatarUrl: null } });
    // userId additif (entrée « Envoyer un message » côté front)
    expect(res[0].captainUserId).toBe('cap1');
    expect(res[0].partnerUserId).toBe('par1');
    const select = (prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any).select;
    expect(select.captain.select.avatarUrl).toBe(true);
    expect(select.partner.select.avatarUrl).toBe(true);
  });

  it('listParticipants enrichit les entrées avec captainLevel et partnerLevel', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: { sport: { key: 'padel' } } } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', captainUserId: 'cap1', partnerUserId: 'par1',
        captain: { firstName: 'A', lastName: 'A', avatarUrl: null },
        partner: { firstName: 'B', lastName: 'B', avatarUrl: null } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'cap1', displayLevel: 4, rd: 80, isProvisional: false },
    ] as any);

    const res = await service.listParticipants('t1');

    expect(res[0].captainLevel).toEqual({ level: 4, tier: expect.any(String), isProvisional: false, reliability: 93 });
    expect(res[0].partnerLevel).toBeNull();
  });

  it('listParticipants utilise le sport du tournoi (tennis) pour les niveaux', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      status: 'PUBLISHED',
      clubSport: { sport: { key: 'tennis' } },
    } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', captainUserId: 'cap1', partnerUserId: 'par1',
        captain: { firstName: 'A', lastName: 'A', avatarUrl: null },
        partner: { firstName: 'B', lastName: 'B', avatarUrl: null } },
    ] as any);
    // sport.findUnique retourne un sport tennis
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-tennis' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'cap1', displayLevel: 5, rd: 80, isProvisional: false },
    ] as any);

    const res = await service.listParticipants('t1');

    // Le niveau doit être celui du sport tennis (displayLevel 5)
    expect(res[0].captainLevel).toEqual({ level: 5, tier: expect.any(String), isProvisional: false, reliability: 93 });
    // On vérifie que sport.findUnique a été appelé avec la clé 'tennis' (pas 'padel')
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'tennis' } })
    );
  });
});

describe('TournamentService — notifications email', () => {
  let service: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); service = new TournamentService(); });

  it('register déclenche la notification d inscription avec l id créé', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' } as any);

    await service.register('t1', 'captain', 'partner');

    expect(notifyTournamentRegistration).toHaveBeenCalledWith('r-new');
  });

  it('cancelRegistration notifie la désinscription ET la promotion du 1er en attente', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE } as any);
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'reg-confirmed', status: 'CONFIRMED' } as any)
      .mockResolvedValueOnce({ id: 'reg-waiting' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-confirmed', status: 'CANCELLED' } as any);

    await service.cancelRegistration('t1', 'captain');

    expect(notifyTournamentCancellation).toHaveBeenCalledWith('reg-confirmed');
    expect(notifyTournamentPromotion).toHaveBeenCalledWith('reg-waiting');
  });

  it('cancelRegistration d une WAITLISTED ne notifie pas de promotion', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValueOnce({ id: 'reg-w', status: 'WAITLISTED' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-w', status: 'CANCELLED' } as any);

    await service.cancelRegistration('t1', 'captain');

    expect(notifyTournamentCancellation).toHaveBeenCalledWith('reg-w');
    expect(notifyTournamentPromotion).not.toHaveBeenCalled();
  });

  it('une erreur d envoi d email ne fait pas échouer l inscription', async () => {
    (notifyTournamentRegistration as jest.Mock).mockRejectedValueOnce(new Error('SMTP down'));
    prismaMock.tournament.findUnique.mockResolvedValue(tournament() as any);
    mockEligibleHappyPath();
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournamentRegistration.create.mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' } as any);

    // notifyTournamentRegistration est best-effort en prod ; ici le mock rejette, mais
    // comme l'inscription est déjà committée, on ne veut pas que l'appelant casse.
    await expect(service.register('t1', 'captain', 'partner')).resolves.toMatchObject({ registration: { id: 'r-new' } });
  });
});

describe('TournamentService.updateTournament — garde-fou paiement', () => {
  it('refuse requirePrepayment=true si Stripe pas ACTIVE', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'NONE' } as any);
    await expect(new TournamentService().updateTournament('t1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('refuse requirePrepayment=true si entryFee < 0,50 €', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 0, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' } as any);
    await expect(new TournamentService().updateTournament('t1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('accepte requirePrepayment=true si Stripe ACTIVE + montant OK + socle légal complet', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({
      stripeAccountStatus: 'ACTIVE',
      legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', legalRepresentative: 'Cam',
      legalEmail: 'c@a.fr', legalPhone: '01', mediatorName: 'CM2C',
    } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await expect(new TournamentService().updateTournament('t1', 'club-demo', { requirePrepayment: true })).resolves.toBeTruthy();
  });

  it('refuse requirePrepayment=true si Stripe ACTIVE mais le socle légal est incomplet', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' } as any);
    await expect(new TournamentService().updateTournament('t1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('annuler un tournoi dont requirePrepayment=true reste possible même si le socle légal est incomplet', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: true } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([]);
    // pas de mock club.findUnique du tout ici — la coupure ne doit JAMAIS être atteinte pour une annulation
    await expect(new TournamentService().updateTournament('t1', 'club-demo', { status: 'CANCELLED' })).resolves.toBeTruthy();
    expect(prismaMock.club.findUnique).not.toHaveBeenCalled();
  });
});

describe('TournamentService.confirmRegistrationPayment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
  });

  it('DUE → PAID, crée un Payment ONLINE et notifie', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', captainUserId: 'captain', tournament: { clubId: 'club-demo', entryFee: 12 },
      } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await new TournamentService().confirmRegistrationPayment('r1', { stripePaymentIntentId: 'pi_1' });

    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tournamentRegistrationId: 'r1', method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1' }) }),
    );
    expect(notifyTournamentRegistration).toHaveBeenCalledWith('r1');
  });

  it('idempotent : si déjà PAID, ne recrée pas de Payment', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      id: 'r1', paymentStatus: 'PAID', captainUserId: 'captain', tournament: { clubId: 'club-demo', entryFee: 12 },
    } as any);
    await new TournamentService().confirmRegistrationPayment('r1', { stripePaymentIntentId: 'pi_1' });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });
});

// `confirmRegistrationPayment` fait CONFIANCE à son appelant : elle n'est sûre que depuis le
// webhook signé, où le regId sort des metadata d'un PI déjà authentifié par Stripe. Exposée
// telle quelle à une route joueur, elle laissait n'importe qui marquer une inscription payée
// avec une chaîne inventée. Ces tests gardent le chemin CLIENT, qui doit tout revérifier.
describe('TournamentService.confirmRegistrationPaymentFromClient', () => {
  const svc = () => new TournamentService();

  /** Inscription DUE de 12 €, capitaine « captain », club avec compte connecté. */
  function mockDueRegistration(overrides: Record<string, unknown> = {}) {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      id: 'r1', paymentStatus: 'DUE', captainUserId: 'captain',
      tournament: { clubId: 'club-demo', entryFee: 12, club: { stripeAccountId: 'acct_1' } },
      ...overrides,
    } as any);
  }

  /** PaymentIntent nominal : réussi, désignant r1 chez club-demo, 12 € encaissés. */
  function mockRetrievedIntent(overrides: Record<string, unknown> = {}) {
    return jest.spyOn(StripeService.prototype, 'retrievePaymentIntent').mockResolvedValue({
      id: 'pi_1', status: 'succeeded', amount: 1200, amount_received: 1200,
      metadata: { tournamentRegistrationId: 'r1', clubId: 'club-demo' },
      ...overrides,
    } as any);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
  });

  it('refuse un identifiant de PaymentIntent inventé (jamais encaissé chez Stripe)', async () => {
    mockDueRegistration();
    jest.spyOn(StripeService.prototype, 'retrievePaymentIntent')
      .mockRejectedValue(new Error('No such payment_intent'));

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_inventé'))
      .rejects.toThrow();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(prismaMock.tournamentRegistration.updateMany).not.toHaveBeenCalled();
  });

  it('refuse un PaymentIntent non abouti', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ status: 'requires_payment_method' });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1'))
      .rejects.toThrow('NOT_PAYABLE');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse un PaymentIntent qui désigne une AUTRE inscription', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ metadata: { tournamentRegistrationId: 'r-autre', clubId: 'club-demo' } });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1'))
      .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse un PaymentIntent encaissé sur un AUTRE club', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ metadata: { tournamentRegistrationId: 'r1', clubId: 'club-autre' } });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1'))
      .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse un montant encaissé inférieur aux frais d inscription', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ amount: 100, amount_received: 100 }); // 1 € pour une inscription à 12 €

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1'))
      .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse de confirmer l inscription d un TIERS', async () => {
    mockDueRegistration();
    const retrieve = mockRetrievedIntent();

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'intrus', 'pi_1'))
      .rejects.toThrow('UNAUTHORIZED');
    expect(retrieve).not.toHaveBeenCalled();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse si le club n a pas de compte Stripe connecté (rien à vérifier)', async () => {
    mockDueRegistration({
      tournament: { clubId: 'club-demo', entryFee: 12, club: { stripeAccountId: null } },
    });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1'))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('accepte un PaymentIntent réellement encaissé pour cette inscription', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', captainUserId: 'captain',
        tournament: { clubId: 'club-demo', entryFee: 12, club: { stripeAccountId: 'acct_1' } },
      } as any)
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', captainUserId: 'captain',
        tournament: { clubId: 'club-demo', entryFee: 12 },
      } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    mockRetrievedIntent();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await svc().confirmRegistrationPaymentFromClient('r1', 'captain', 'pi_1');

    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tournamentRegistrationId: 'r1', method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1',
        }),
      }),
    );
  });
});

describe('TournamentService.chargePromotedRegistration', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  const reg = (over: Record<string, unknown> = {}) => ({
    id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', captainUserId: 'captain',
    tournamentId: 't1', tournament: { clubId: 'club-demo', entryFee: 12 }, ...over,
  });

  it('débit OK → PAID + Payment + notif promotion', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue(reg() as any);
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession').mockResolvedValue('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new TournamentService().chargePromotedRegistration('r1');

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tournamentRegistrationId: 'r1', stripePaymentIntentId: 'pi_ok' }) }));
    expect(notifyTournamentPromotion).toHaveBeenCalledWith('r1');
  });

  it('carte refusée → annule la place (CANCELLED, aucun Payment pour r1) et promeut le suivant', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce(reg() as any)            // 1er appel : reg à débiter
      .mockResolvedValueOnce(reg({ id: 'r2' }) as any); // récursion sur le suivant promu
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new TournamentService().chargePromotedRegistration('r1');

    // r1 (carte refusée) est passée CANCELLED…
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' }, data: expect.objectContaining({ status: 'CANCELLED' }) }),
    );
    // … et aucun Payment n'est persisté pour r1 (seul r2, débité avec succès, en a un).
    expect(prismaMock.payment.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tournamentRegistrationId: 'r1' }) }),
    );
    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tournamentRegistrationId: 'r2', stripePaymentIntentId: 'pi_ok' }) }),
    );
    expect(notifyTournamentCancellation).toHaveBeenCalledWith('r1');
    // Promotion notifiée exactement une fois (pas de pré-notif avant la récursion).
    expect((notifyTournamentPromotion as jest.Mock).mock.calls).toEqual([['r2']]);
  });

  // Bug corrigé (revue de code Task 7) : la synchro du groupe de chat DOIT suivre la promotion
  // réellement confirmée par la cascade de refus de carte, pas l'id pré-charge. r1 (décliné,
  // annulé) et r2 (débité avec succès) ont des binômes DISTINCTS pour détecter une confusion.
  it('carte refusée → syncPromotion cible le gagnant réel de la cascade (r2), jamais r1 (annulé)', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce(reg({ captainUserId: 'c1', partnerUserId: 'p1' }) as any)            // 1er appel : reg à débiter (r1, décliné)
      .mockResolvedValueOnce(reg({ id: 'r2', captainUserId: 'c2', partnerUserId: 'p2' }) as any); // récursion sur le suivant promu (r2, débité avec succès)
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new TournamentService().chargePromotedRegistration('r1');

    expect(groupChatService.syncPromotion).toHaveBeenCalledTimes(1);
    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('tournament', 't1', 'c2', 'p2');
    expect(groupChatService.syncPromotion).not.toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
  });

  // Gap 2 (suite de la revue holistique post-Task 18) : une place CONFIRMED+DUE incluse au
  // groupe à la clôture, dont le débit off-session échoue ensuite (carte refusée), doit aussi
  // en sortir — sinon même fuite « membre fantôme » que releaseExpiredRegistration (gap 1), avec
  // pour déclencheur le refus de carte plutôt que l'expiration du délai de paiement.
  it('carte refusée → appelle syncRemoval pour le binôme décliné (gap 2 : cascade de refus)', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce(reg({ captainUserId: 'c1', partnerUserId: 'p1' }) as any)            // 1er appel : reg à débiter (r1, décliné)
      .mockResolvedValueOnce(reg({ id: 'r2', captainUserId: 'c2', partnerUserId: 'p2' }) as any); // récursion sur le suivant promu (r2, débité avec succès)
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new TournamentService().chargePromotedRegistration('r1');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
  });

  it('un rejet de syncRemoval ne fait pas échouer la cascade de refus de carte (best-effort)', async () => {
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce(reg({ captainUserId: 'c1', partnerUserId: 'p1' }) as any)
      .mockResolvedValueOnce(reg({ id: 'r2', captainUserId: 'c2', partnerUserId: 'p2' }) as any);
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any);
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
    (groupChatService.syncRemoval as jest.Mock).mockRejectedValueOnce(new Error('boom'));

    await expect(new TournamentService().chargePromotedRegistration('r1')).resolves.toBeUndefined();
  });
});

describe('TournamentService.adminPromoteRegistration — paiement', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('place déjà promue ailleurs (updateMany count 0) → aucun débit Stripe', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any); // findClubRegistration
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 0 } as any); // une autre promotion a gagné
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE' } as any);
    const chargeSpy = jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession');

    await new TournamentService().adminPromoteRegistration('t1', 'r1', 'club-demo');

    expect(chargeSpy).not.toHaveBeenCalled();
  });

  it('promotion payante normale → débit off-session exactement une fois', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.tournamentRegistration.findUnique
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', captainUserId: 'captain', tournamentId: 't1', tournament: { clubId: 'club-demo', entryFee: 12 } } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    const chargeSpy = jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession').mockResolvedValue('pi_ok');
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new TournamentService().adminPromoteRegistration('t1', 'r1', 'club-demo');

    expect(chargeSpy).toHaveBeenCalledTimes(1);
    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tournamentRegistrationId: 'r1', stripePaymentIntentId: 'pi_ok' }) }),
    );
  });
});

describe('TournamentService.cancelRegistration — promotion payante', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); }); // ne pas laisser fuiter le spy sur chargePromotedRegistration

  function setupPaidCancel() {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'reg-confirmed', status: 'CONFIRMED' } as any) // inscription du capitaine
      .mockResolvedValueOnce({ id: 'reg-waiting' } as any);                        // 1er en attente promu
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'reg-confirmed', status: 'CANCELLED' } as any);
  }

  it('notifie la désinscription mais PAS la promotion (déléguée au débit, pas de doublon)', async () => {
    setupPaidCancel();
    const chargeSpy = jest.spyOn(TournamentService.prototype, 'chargePromotedRegistration').mockResolvedValue(undefined);

    await new TournamentService().cancelRegistration('t1', 'captain');

    expect(notifyTournamentCancellation).toHaveBeenCalledWith('reg-confirmed');
    expect(notifyTournamentPromotion).not.toHaveBeenCalled(); // la notif promo part du débit réussi
    expect(chargeSpy).toHaveBeenCalledWith('reg-waiting');
  });

  it('un débit qui échoue (post-commit) ne fait pas échouer la désinscription', async () => {
    setupPaidCancel();
    jest.spyOn(TournamentService.prototype, 'chargePromotedRegistration').mockRejectedValue(new Error('BOOM'));

    await expect(new TournamentService().cancelRegistration('t1', 'captain')).resolves.toMatchObject({ id: 'reg-confirmed' });
    expect(notifyTournamentCancellation).toHaveBeenCalledWith('reg-confirmed');
  });
});

describe('TournamentService.cancelRegistration — remboursement', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('inscription PAID annulée avant clôture → RefundService.refund appelé + REFUNDED', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay1', amount: 12 } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf1' } as any);

    await new TournamentService().cancelRegistration('t1', 'captain');

    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 12 }));
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'r1' }, data: { paymentStatus: 'REFUNDED' } }));
  });

  it('inscription NONE (gratuite) → pas de remboursement', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');
    await new TournamentService().cancelRegistration('t1', 'captain');
    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('TournamentService.listNationalTournaments', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('filtre PUBLISHED + à venir + club ACTIVE & opt-in ; renvoie club + compteurs', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([
      { id: 't1', name: 'GP Paris', category: 'P500', gender: 'MEN', startTime: FUTURE, maxTeams: 16,
        club: { slug: 'paris', name: 'Padel Paris', city: 'Paris', department: 'Paris', departmentCode: '75', timezone: 'Europe/Paris', accentColor: '#5e93da', logoUrl: null, latitude: 48.85, longitude: 2.35 },
        clubSport: { sport: { key: 'padel', name: 'Padel' } } },
    ] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([
      { tournamentId: 't1', status: 'CONFIRMED', _count: { _all: 3 } },
    ] as any);

    const res = await svc.listNationalTournaments();

    const where = (prismaMock.tournament.findMany.mock.calls[0][0] as any).where;
    expect(where.status).toBe('PUBLISHED');
    // `sitePublished` en plus du socle légal : un club en préparation ne peuple pas le
    // calendrier national, même socle complet et opt-in coché.
    expect(where.club).toEqual({ status: 'ACTIVE', sitePublished: true, listTournamentsNationally: true, ...LEGAL_SOCLE_WHERE });
    expect(where.startTime.gte).toBeInstanceOf(Date);
    expect(where.startTime.lte).toBeInstanceOf(Date);
    expect(res[0]).toMatchObject({ id: 't1', confirmedCount: 3, waitlistCount: 0, club: { departmentCode: '75', timezone: 'Europe/Paris' }, sport: { key: 'padel', name: 'Padel' } });
  });

  it('liste vide si aucun tournoi', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    const res = await svc.listNationalTournaments();
    expect(res).toEqual([]);
  });
});

describe('espace J/A — gate', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('resolveReferee : vrai pour un membre ACTIVE avec la facette', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true } as any);
    await expect(svc.resolveReferee('club-1', 'u1')).resolves.toBe(true);
    expect(prismaMock.clubMembership.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId_clubId: { userId: 'u1', clubId: 'club-1' } } }),
    );
  });

  it('resolveReferee : faux si la facette est décochée', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: false } as any);
    await expect(svc.resolveReferee('club-1', 'u1')).resolves.toBe(false);
  });

  it('resolveReferee : faux si le membre est BLOCKED, même J/A', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED', isReferee: true } as any);
    await expect(svc.resolveReferee('club-1', 'u1')).resolves.toBe(false);
  });

  it('resolveReferee : faux si aucune adhésion', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(svc.resolveReferee('club-1', 'u1')).resolves.toBe(false);
  });

  it('assertRefereeOwnsTournament : TOURNAMENT_NOT_YOURS pour un autre J/A', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'autre' } as any);
    await expect(svc.refereeListRegistrations('club-1', 'u1', 't1')).rejects.toThrow('TOURNAMENT_NOT_YOURS');
    expect(prismaMock.tournamentRegistration.findMany).not.toHaveBeenCalled();
  });

  it('assertRefereeOwnsTournament : TOURNAMENT_NOT_FOUND si le tournoi est d’un autre club', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-2', refereeUserId: 'u1' } as any);
    await expect(svc.refereeListRegistrations('club-1', 'u1', 't1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('assertRefereeOwnsTournament : TOURNAMENT_NOT_FOUND si le tournoi n’existe pas', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(null as any);
    await expect(svc.refereeListRegistrations('club-1', 'u1', 't1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });
});

const YESTERDAY = new Date(Date.now() - 86_400_000);
const TOMORROW = new Date(Date.now() + 86_400_000);

/**
 * Mini-évaluateur du fragment `where` de scope : applique la clause Prisma produite par
 * listRefereeTournaments à une fixture, pour verrouiller la RÈGLE (« fini » = endTime ?? startTime)
 * et pas seulement la forme. Une clause d'une autre forme ne matche rien → le test tombe (fail-safe).
 */
function scopeMatches(where: any, t: { startTime: Date; endTime: Date | null }): boolean {
  const cmp = (cond: any, value: Date | null): boolean => {
    if (cond === null) return value === null;
    if (cond?.gte instanceof Date) return value !== null && value >= cond.gte;
    if (cond?.lt instanceof Date) return value !== null && value < cond.lt;
    return false;
  };
  const branchMatches = (branch: any) =>
    Object.entries(branch).every(([field, cond]) => cmp(cond, field === 'endTime' ? t.endTime : t.startTime));
  return Array.isArray(where?.OR) && where.OR.some(branchMatches);
}

/** Renvoie la clause `where` passée à tournament.findMany pour un scope donné. */
async function scopeWhere(svc: TournamentService, scope: 'upcoming' | 'past') {
  jest.clearAllMocks();
  prismaMock.tournament.findMany.mockResolvedValue([] as any);
  await svc.listRefereeTournaments('club-1', 'u1', scope);
  return (prismaMock.tournament.findMany.mock.calls[0][0] as any).where;
}

describe('espace J/A — lecture', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('listRefereeTournaments : filtre sur refereeUserId et le scope à venir', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    await svc.listRefereeTournaments('club-1', 'u1', 'upcoming');
    const arg = prismaMock.tournament.findMany.mock.calls[0][0] as any;
    expect(arg.where.clubId).toBe('club-1');
    expect(arg.where.refereeUserId).toBe('u1');
    expect(arg.orderBy).toEqual({ startTime: 'asc' });
    expect(arg.take).toBeUndefined();
  });

  it('listRefereeTournaments : scope passé = desc, cap 30', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    await svc.listRefereeTournaments('club-1', 'u1', 'past');
    const arg = prismaMock.tournament.findMany.mock.calls[0][0] as any;
    expect(arg.where.refereeUserId).toBe('u1');
    expect(arg.orderBy).toEqual({ startTime: 'desc' });
    expect(arg.take).toBe(30);
  });

  // Règle : « fini » = endTime ?? startTime. Garde anti-régression — quiconque « simplifie »
  // ce filtre en startTime seul remet le tournoi du jour J sous « Passés » et fait tomber ceci.
  it('listRefereeTournaments : un tournoi en cours (commencé hier, fini demain) est « à venir », jamais « passé »', async () => {
    const enCours = { startTime: YESTERDAY, endTime: TOMORROW };
    expect(scopeMatches(await scopeWhere(svc, 'upcoming'), enCours)).toBe(true);
    expect(scopeMatches(await scopeWhere(svc, 'past'), enCours)).toBe(false);
  });

  it('listRefereeTournaments : sans endTime, le scope bascule sur startTime (hier → passé)', async () => {
    const hierSansFin = { startTime: YESTERDAY, endTime: null };
    expect(scopeMatches(await scopeWhere(svc, 'past'), hierSansFin)).toBe(true);
    expect(scopeMatches(await scopeWhere(svc, 'upcoming'), hierSansFin)).toBe(false);
  });

  it('listRefereeTournaments : ni trou ni doublon — tout tournoi tombe dans exactement un scope', async () => {
    const upcoming = await scopeWhere(svc, 'upcoming');
    const past = await scopeWhere(svc, 'past');
    const fixtures = [
      { startTime: TOMORROW, endTime: null },       // à venir, sans fin
      { startTime: TOMORROW, endTime: TOMORROW },   // à venir, avec fin
      { startTime: YESTERDAY, endTime: TOMORROW },  // en cours
      { startTime: YESTERDAY, endTime: null },      // passé, sans fin
      { startTime: YESTERDAY, endTime: YESTERDAY }, // passé, avec fin
    ];
    for (const t of fixtures) {
      expect([scopeMatches(upcoming, t), scopeMatches(past, t)].filter(Boolean)).toHaveLength(1);
    }
  });

  it('listRefereeTournaments : hydrate les compteurs confirmés / attente', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([
      { id: 't1', name: 'GP du club', category: 'P100', gender: 'MEN', status: 'PUBLISHED', startTime: FUTURE, endTime: null, registrationDeadline: FUTURE, maxTeams: 8 },
    ] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([
      { tournamentId: 't1', status: 'CONFIRMED', _count: { _all: 5 } },
      { tournamentId: 't1', status: 'WAITLISTED', _count: { _all: 2 } },
    ] as any);

    const rows = await svc.listRefereeTournaments('club-1', 'u1', 'upcoming');

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 't1', name: 'GP du club', maxTeams: 8, confirmedCount: 5, waitlistCount: 2 });
  });

  it('refereeListRegistrations : expose licence + téléphone, jamais userId', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'u1' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      {
        id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID',
        captainUserId: 'c1', partnerUserId: 'p1',
        captain: { firstName: 'Léa', lastName: 'Girard', avatarUrl: null, phone: '0600000001' },
        partner: { firstName: 'Zoé', lastName: 'Marin', avatarUrl: null, phone: null },
      },
      {
        id: 'r2', status: 'WAITLISTED', paymentStatus: 'NONE',
        captainUserId: 'c2', partnerUserId: 'p2',
        captain: { firstName: 'Tom', lastName: 'Roy', avatarUrl: null, phone: null },
        partner: { firstName: 'Ana', lastName: 'Diaz', avatarUrl: null, phone: null },
      },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([{ userId: 'c1', membershipNo: '12345' }] as any);

    const rows = await svc.refereeListRegistrations('club-1', 'u1', 't1');

    expect(rows[0].captain).toEqual({
      firstName: 'Léa', lastName: 'Girard', avatarUrl: null, phone: '0600000001', membershipNo: '12345',
    });
    expect(rows[0].partner?.membershipNo).toBeNull();
    expect(JSON.stringify(rows)).not.toContain('c1'); // userId jamais exposé
    expect(rows[1].waitlistPosition).toBe(1);
    expect(rows[0].waitlistPosition).toBeNull();
  });

  it('refereeListRegistrations : exclut les annulés et cherche les licences du bon club, en une requête', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'u1' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      {
        id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE',
        captainUserId: 'c1', partnerUserId: 'p1',
        captain: { firstName: 'Léa', lastName: 'Girard', avatarUrl: null, phone: null },
        partner: { firstName: 'Zoé', lastName: 'Marin', avatarUrl: null, phone: null },
      },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);

    await svc.refereeListRegistrations('club-1', 'u1', 't1');

    const regArg = prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any;
    expect(regArg.where).toEqual({ tournamentId: 't1', status: { not: 'CANCELLED' } });
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.clubMembership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clubId: 'club-1', userId: { in: ['c1', 'p1'] } } }),
    );
  });

  it('refereeListRegistrations : aucun inscrit → pas de requête de licences', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'u1' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);

    await expect(svc.refereeListRegistrations('club-1', 'u1', 't1')).resolves.toEqual([]);
    expect(prismaMock.clubMembership.findMany).not.toHaveBeenCalled();
  });
});

describe('espace J/A — écriture (délégation au cœur admin)', () => {
  let svc: TournamentService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentService();
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'u1' } as any);
  });

  // Le J/A ne redéclare AUCUNE règle métier : il pose l'assertion de propriété puis délègue.
  // L'assertion porte sur l'ORDRE des arguments (le J/A prend clubId en tête, le cœur en queue) :
  // c'est le seul vrai piège de la délégation, et un remap fautif tomberait ici.
  it('refereePromoteRegistration délègue au cœur admin', async () => {
    const spy = jest.spyOn(svc, 'adminPromoteRegistration').mockResolvedValue({ id: 'r1' } as never);
    await svc.refereePromoteRegistration('club-1', 'u1', 't1', 'r1');
    expect(spy).toHaveBeenCalledWith('t1', 'r1', 'club-1');
  });

  it('refereeRemoveRegistration délègue au cœur admin', async () => {
    const spy = jest.spyOn(svc, 'adminRemoveRegistration').mockResolvedValue({ id: 'r1' } as never);
    await svc.refereeRemoveRegistration('club-1', 'u1', 't1', 'r1');
    expect(spy).toHaveBeenCalledWith('t1', 'r1', 'club-1');
  });

  it('refereePromoteRegistration renvoie le résultat du cœur (pas de réécriture)', async () => {
    jest.spyOn(svc, 'adminPromoteRegistration').mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as never);
    await expect(svc.refereePromoteRegistration('club-1', 'u1', 't1', 'r1'))
      .resolves.toMatchObject({ id: 'r1', status: 'CONFIRMED' });
  });

  // Kill-switch : le gate court AVANT la délégation. Si l'assertion passait après (ou pas du tout),
  // le cœur serait appelé et le J/A d'un autre tournoi écrirait sur celui-ci.
  it('kill-switch : un J/A sur le tournoi d’un autre ne peut pas promouvoir', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'autre' } as any);
    const spy = jest.spyOn(svc, 'adminPromoteRegistration');
    await expect(svc.refereePromoteRegistration('club-1', 'u1', 't1', 'r1')).rejects.toThrow('TOURNAMENT_NOT_YOURS');
    expect(spy).not.toHaveBeenCalled();
  });

  it('kill-switch : un J/A sur le tournoi d’un autre ne peut pas retirer un binôme', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-1', refereeUserId: 'autre' } as any);
    const spy = jest.spyOn(svc, 'adminRemoveRegistration');
    await expect(svc.refereeRemoveRegistration('club-1', 'u1', 't1', 'r1')).rejects.toThrow('TOURNAMENT_NOT_YOURS');
    expect(spy).not.toHaveBeenCalled();
  });

  it('kill-switch : un tournoi d’un autre club est invisible (TOURNAMENT_NOT_FOUND), aucune écriture', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ clubId: 'club-2', refereeUserId: 'u1' } as any);
    const spy = jest.spyOn(svc, 'adminRemoveRegistration');
    await expect(svc.refereeRemoveRegistration('club-1', 'u1', 't1', 'r1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
    expect(spy).not.toHaveBeenCalled();
  });
});

// Sans cette garde, PATCH { refereeUserId: 'nimporte-qui' } ouvrirait l'espace J/A du club à
// n'importe quel User de la plateforme, non-membre compris. C'est une garde de sécurité.
describe('désignation du J/A', () => {
  let svc: TournamentService;
  const found = { id: 't1', status: 'DRAFT', entryFee: 0, requirePrepayment: false };
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  const createInput = (over: Record<string, unknown> = {}) => ({
    clubSportId: 'cs1', name: 'Open', category: 'P100', gender: 'MEN' as const,
    startTime: FUTURE, registrationDeadline: FUTURE, ...over,
  });

  it('updateTournament refuse un J/A qui n’a pas la facette (REFEREE_INVALID)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: false } as any);
    await expect(svc.updateTournament('t1', 'club-1', { refereeUserId: 'u9' })).rejects.toThrow('REFEREE_INVALID');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled(); // rien n'est écrit
  });

  it('updateTournament refuse un J/A BLOCKED, même avec la facette', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED', isReferee: true } as any);
    await expect(svc.updateTournament('t1', 'club-1', { refereeUserId: 'u9' })).rejects.toThrow('REFEREE_INVALID');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled();
  });

  it('updateTournament refuse un non-membre du club', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(svc.updateTournament('t1', 'club-1', { refereeUserId: 'u9' })).rejects.toThrow('REFEREE_INVALID');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled();
  });

  // Le J/A GARDE sa mission quand la facette lui est retirée (la facette ne fait que le rendre
  // désignable) — et le formulaire de /admin/tournaments renvoie TOUJOURS refereeUserId, via
  // l'option de repli « J/A actuel (hors liste) ». Valider à chaque PATCH figeait donc le
  // tournoi dès son J/A déchu : changer le seul nombre d'équipes échouait en REFEREE_INVALID.
  it('updateTournament : garder le J/A inchangé passe, même déchu de la facette', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ ...found, refereeUserId: 'dechu' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: false } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);

    await expect(svc.updateTournament('t1', 'club-1', { maxTeams: 16, refereeUserId: 'dechu' }))
      .resolves.toBeDefined();
    expect((prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data.refereeUserId).toBe('dechu');
  });

  it('updateTournament : désigner un NOUVEAU J/A sans la facette reste refusé, même si l’ancien était déchu', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ ...found, refereeUserId: 'dechu' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: false } as any);

    await expect(svc.updateTournament('t1', 'club-1', { refereeUserId: 'intrus' })).rejects.toThrow('REFEREE_INVALID');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled();
  });

  it('updateTournament accepte un J/A qui a la facette', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { refereeUserId: 'u9' });
    expect((prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data.refereeUserId).toBe('u9');
  });

  // La facette est vérifiée dans LE club du tournoi : un J/A du club A ne doit pas pouvoir être
  // désigné sur un tournoi du club B au prétexte qu'il est J/A quelque part.
  it('updateTournament vérifie la facette dans le club du tournoi', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { refereeUserId: 'u9' });
    expect(prismaMock.clubMembership.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId_clubId: { userId: 'u9', clubId: 'club-1' } } }),
    );
  });

  it('updateTournament : null retire le J/A sans vérification', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { refereeUserId: null });
    expect((prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data.refereeUserId).toBeNull();
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });

  it('updateTournament sans refereeUserId ne touche pas au J/A en place', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(found as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { name: 'Open P250' });
    const data = (prismaMock.tournament.update as jest.Mock).mock.calls[0][0].data;
    expect(data).not.toHaveProperty('refereeUserId');
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });

  // La garde couvre les DEUX chemins d'écriture : créer un tournoi avec un J/A bidon doit
  // échouer comme l'éditer. Sinon le trou se rouvre à la création.
  it('createTournament refuse un J/A qui n’a pas la facette (REFEREE_INVALID)', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: false } as any);
    await expect(svc.createTournament('club-1', createInput({ refereeUserId: 'u9' }) as any)).rejects.toThrow('REFEREE_INVALID');
    expect(prismaMock.tournament.create).not.toHaveBeenCalled();
  });

  it('createTournament accepte un J/A qui a la facette', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true } as any);
    prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
    await svc.createTournament('club-1', createInput({ refereeUserId: 'u9' }) as any);
    expect((prismaMock.tournament.create as jest.Mock).mock.calls[0][0].data.refereeUserId).toBe('u9');
  });

  // Désignation TARDIVE : le groupe de chat est créé à la clôture des inscriptions, donc un J/A
  // nommé après coup resterait dehors sans cette synchro (bug latent depuis toujours côté tournoi).
  it('updateTournament : changer le J/A synchronise le groupe (ancien → nouveau)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ ...found, refereeUserId: 'ancien-ja' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isReferee: true } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { refereeUserId: 'nouveau-ja' });
    expect(groupChatService.syncHost).toHaveBeenCalledWith('tournament', 't1', 'ancien-ja', 'nouveau-ja');
  });

  it('updateTournament sans refereeUserId ne touche jamais au groupe', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ ...found, refereeUserId: 'ancien-ja' } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);
    await svc.updateTournament('t1', 'club-1', { name: 'Open P250' });
    expect(groupChatService.syncHost).not.toHaveBeenCalled();
  });

  it('createTournament sans J/A ne vérifie rien', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.tournament.create.mockResolvedValue({ id: 't1' } as any);
    await svc.createTournament('club-1', createInput() as any);
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });
});

// Le J/A est une donnée interne : `refereeUserId` est un userId, et les lectures publiques
// sont anonymes (GET /api/clubs/:slug/tournaments, /api/tournaments/:id, /national).
// Spec §7 : « nom seul, jamais le userId ». La défense est une ALLOWLIST de colonnes
// (`select`) et non un retrait a posteriori : une colonne privée future ne fuite pas par défaut.
describe('projection publique — refereeUserId ne fuite pas', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  /** Colonnes demandées par un findMany/findUnique mocké. `path` = relation imbriquée. */
  const selectOf = (mock: jest.Mock, path?: string) => {
    const args = mock.mock.calls[0][0] as any;
    if (!path) return args.select;
    const rel = args.select?.[path] ?? args.include?.[path]; // la relation peut pendre de l'un ou l'autre
    return rel?.select;
  };

  it('listPublicByClubSlug ne demande pas refereeUserId', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    await svc.listPublicByClubSlug('club-demo');

    const select = selectOf(prismaMock.tournament.findMany as jest.Mock);
    expect(select).toBeDefined();                 // projection explicite, pas un include fourre-tout
    expect(select.refereeUserId).toBeUndefined(); // la colonne n'est même pas lue
    expect(select.name).toBe(true);               // …mais le reste de la fiche est bien exposé
  });

  it('listNationalTournaments ne demande pas refereeUserId', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    await svc.listNationalTournaments();

    const select = selectOf(prismaMock.tournament.findMany as jest.Mock);
    expect(select).toBeDefined();
    expect(select.refereeUserId).toBeUndefined();
    expect(select.club).toBeDefined(); // la projection club du calendrier national est conservée
  });

  it('getById ne demande pas refereeUserId', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', status: 'PUBLISHED', referee: null,
      // Colonnes non-nullables lues par le hash de la carte OG (cardVersion).
      name: 'Open', category: 'P100', gender: 'MIXED', maxTeams: 16,
      startTime: new Date('2099-01-02T09:00:00Z'), endTime: null,
      registrationDeadline: new Date('2099-01-01T00:00:00Z'),
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#096aca' },
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
    } as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    await svc.getById('t1');

    const select = selectOf(prismaMock.tournament.findUnique as jest.Mock);
    expect(select).toBeDefined();
    expect(select.refereeUserId).toBeUndefined();
  });

  it('listUserRegistrations ne demande pas refereeUserId sur le tournoi imbriqué', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);

    await svc.listUserRegistrations('me');

    const select = selectOf(prismaMock.tournamentRegistration.findMany as jest.Mock, 'tournament');
    expect(select).toBeDefined();
    expect(select.refereeUserId).toBeUndefined();
    expect(select.club).toBeDefined(); // slug/nom/fuseau du club toujours là
  });

  // Le pendant : l'admin en a besoin pour pré-sélectionner son picker de J/A.
  it('listForAdmin expose refereeUserId (le picker admin en dépend)', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([{ id: 't1', refereeUserId: 'u1' }] as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    const [t] = await svc.listForAdmin('club-demo');

    expect((t as Record<string, unknown>).refereeUserId).toBe('u1');
  });
});

describe('getById — J/A public (nom seul)', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  const mockTournament = (referee: unknown) => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', clubId: 'club-1', name: 'Open', status: 'PUBLISHED', referee,
      // Colonnes non-nullables lues par le hash de la carte OG (cardVersion).
      category: 'P100', gender: 'MIXED', maxTeams: 16,
      startTime: new Date('2099-01-02T09:00:00Z'), endTime: null,
      registrationDeadline: new Date('2099-01-01T00:00:00Z'),
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#096aca' },
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
    } as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);
  };

  it('expose le nom du J/A désigné, et aucun userId', async () => {
    // `id` volontairement présent dans le mock : si quelqu'un ajoute `id: true` au select du
    // J/A et étale l'objet tel quel, le userId partirait en clair. La projection { name } l'interdit.
    mockTournament({ id: 'u-referee', firstName: 'Julien', lastName: 'Martin', clubMemberships: [] });

    const dto = await svc.getById('t1');

    expect(dto.referee).toEqual({ name: 'Julien Martin', contactable: false });
    expect(JSON.stringify(dto)).not.toContain('u-referee');
  });

  it('referee: null quand aucun J/A n’est désigné', async () => {
    mockTournament(null);
    const dto = await svc.getById('t1');
    expect(dto.referee).toBeNull();
  });
});

// La contactabilité est un booléen CALCULÉ serveur : politique du membre + clôture +
// kill-switch facette (miroir de resolveReferee). La membership du J/A est lue via la
// relation referee.clubMemberships — refereeUserId n'est jamais lu sur ce chemin public.
describe('getById — contactabilité du J/A', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  const FUTURE = '2099-01-01T00:00:00Z', PAST = '2000-01-01T00:00:00Z';
  const referee = (policy: string, over: Record<string, unknown> = {}) => ({
    firstName: 'Julien', lastName: 'Martin',
    clubMemberships: [{ clubId: 'club-1', status: 'ACTIVE', isReferee: true, refereeContactPolicy: policy, ...over }],
  });
  const mockT = (ref: unknown, deadline: string) => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', clubId: 'club-1', name: 'Open', status: 'PUBLISHED',
      // Colonnes non-nullables lues par le hash de la carte OG (cardVersion).
      category: 'P100', gender: 'MIXED', maxTeams: 16,
      startTime: new Date('2099-01-02T09:00:00Z'), endTime: null,
      registrationDeadline: new Date(deadline), referee: ref,
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#096aca' },
      clubSport: { sport: { key: 'padel', name: 'Padel' } },
    } as any);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);
  };

  it('ALWAYS → contactable même avant la clôture', async () => {
    mockT(referee('ALWAYS'), FUTURE);
    const dto = await svc.getById('t1');
    expect(dto.referee).toEqual({ name: 'Julien Martin', contactable: true });
  });

  it('AFTER_DEADLINE avant clôture → non contactable', async () => {
    mockT(referee('AFTER_DEADLINE'), FUTURE);
    expect((await svc.getById('t1')).referee?.contactable).toBe(false);
  });

  it('AFTER_DEADLINE après clôture → contactable', async () => {
    mockT(referee('AFTER_DEADLINE'), PAST);
    expect((await svc.getById('t1')).referee?.contactable).toBe(true);
  });

  it('NEVER → jamais contactable, même clôturé', async () => {
    mockT(referee('NEVER'), PAST);
    expect((await svc.getById('t1')).referee?.contactable).toBe(false);
  });

  it('facette retirée → non contactable (kill-switch, comme resolveReferee)', async () => {
    mockT(referee('ALWAYS', { isReferee: false }), PAST);
    expect((await svc.getById('t1')).referee?.contactable).toBe(false);
  });

  it('adhésion non-ACTIVE → non contactable', async () => {
    mockT(referee('ALWAYS', { status: 'BLOCKED' }), PAST);
    expect((await svc.getById('t1')).referee?.contactable).toBe(false);
  });

  it("la membership d'un AUTRE club ne compte pas", async () => {
    mockT(referee('ALWAYS', { clubId: 'club-2' }), PAST);
    expect((await svc.getById('t1')).referee?.contactable).toBe(false);
  });

  // Invariant central du canal de contact : la fiche est indexable et reprise dans le
  // calendrier national. Un numéro en clair y serait moissonné — il ne sort QUE par la route
  // authentifiée `getRefereeContact`, jamais par cette lecture publique.
  it('ni userId, ni memberships, ni la coordonnée du J/A ne fuitent dans le payload', async () => {
    mockT({
      id: 'u-referee',
      ...referee('ALWAYS', { refereeContactChannel: 'PHONE', refereeContactValue: '06 12 34 56 78' }),
    }, PAST);
    const dto = await svc.getById('t1');
    const json = JSON.stringify(dto);
    expect(json).not.toContain('u-referee');
    expect(json).not.toContain('clubMemberships');
    expect(json).not.toContain('refereeContactPolicy');
    expect(json).not.toContain('refereeContactChannel');
    expect(json).not.toContain('06 12 34 56 78');
  });
});

describe('TournamentService.adminRemoveRegistration — remboursement', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('retrait admin d une inscription PAID → RefundService.refund appelé (motif club) + REFUNDED', async () => {
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any); // dans la tx
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    // 3e appel findFirst (recherche de promotion dans cancelAndPromoteTx) → undefined = pas de promu.
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay1', amount: 12 } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf1' } as any);

    await new TournamentService().adminRemoveRegistration('t1', 'r1', 'club-demo');

    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 12, reason: 'Retrait par le club' }));
  });

  it('retrait admin d une inscription non payée → pas de remboursement', async () => {
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');

    await new TournamentService().adminRemoveRegistration('t1', 'r1', 'club-demo');

    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('TournamentService.updateTournament — remboursement à l annulation', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('annulation du tournoi par le club → rembourse chaque inscription PAID (motif club)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: true } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }] as any);
    prismaMock.payment.findFirst
      .mockResolvedValueOnce({ id: 'pay1', amount: 12 } as any)
      .mockResolvedValueOnce({ id: 'pay2', amount: 12 } as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({} as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf' } as any);

    await new TournamentService().updateTournament('t1', 'club-demo', { status: 'CANCELLED' });

    expect(refundSpy).toHaveBeenCalledTimes(2);
    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 12, reason: 'Annulation par le club' }));
    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay2', amount: 12, reason: 'Annulation par le club' }));
  });

  it('mise à jour SANS transition vers CANCELLED → aucun remboursement', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: false } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'PUBLISHED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');

    await new TournamentService().updateTournament('t1', 'club-demo', { name: 'Nouveau nom' });

    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('table de marque — lecture', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('listMarkTable expose userId (surface d\'action, pas la même règle que le roster)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', name: 'Grand Prix', category: 'P500', gender: 'MEN', maxTeams: 12,
    } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      {
        id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE', createdAt: new Date(),
        captainUserId: 'c1', partnerUserId: 'p1', captainPresence: 'PRESENT', partnerPresence: 'ABSENT',
        captain: { firstName: 'A', lastName: 'B', avatarUrl: null, phone: null },
        partner: { firstName: 'C', lastName: 'D', avatarUrl: null, phone: null },
      },
    ] as any);
    (prismaMock.tournamentBenchEntry.findMany as jest.Mock).mockResolvedValue([]);
    (prismaMock.tournamentLogEntry.findMany as jest.Mock).mockResolvedValue([]);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);

    const view = await svc.listMarkTable('club-1', 't1');
    expect(view.registrations[0].captain.userId).toBe('c1');
    expect(view.registrations[0].captain.presence).toBe('PRESENT');
    expect(view.registrations[0].partner.presence).toBe('ABSENT');
    expect(view.pointedCount).toBe(1);
    expect(view.totalSlots).toBe(2);
  });

  it('listMarkTable expose groupChatEnabled du tournoi (Task 16 — interrupteur chat de groupe)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', name: 'Grand Prix', category: 'P500', gender: 'MEN', maxTeams: 12, groupChatEnabled: false,
    } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([]);
    (prismaMock.tournamentBenchEntry.findMany as jest.Mock).mockResolvedValue([]);
    (prismaMock.tournamentLogEntry.findMany as jest.Mock).mockResolvedValue([]);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);

    const view = await svc.listMarkTable('club-1', 't1');
    expect(view.tournament.groupChatEnabled).toBe(false);
  });

  it('listMarkTable : expose le sexe, openToWomen et startTime', async () => {
    (prismaMock.tournament.findFirst as jest.Mock).mockResolvedValue({
      id: 't1', name: 'Grand Prix', category: 'P500', gender: 'MIXED', openToWomen: false, maxTeams: 8,
      groupChatEnabled: true, drawStatus: 'NONE', startTime: new Date('2026-08-15T06:30:00.000Z'),
    } as any);
    (prismaMock.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([{
      id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE',
      captainUserId: 'c1', partnerUserId: 'p1', captainPresence: 'UNSEEN', partnerPresence: 'UNSEEN',
      captain: { firstName: 'Bernard', lastName: 'X', avatarUrl: null, phone: null, sex: 'MALE' },
      partner: { firstName: 'Alice', lastName: 'Y', avatarUrl: null, phone: null, sex: 'FEMALE' },
    }] as any);
    (prismaMock.tournamentBenchEntry.findMany as jest.Mock).mockResolvedValue([{
      userId: 'u9', source: 'WALK_IN',
      user: { firstName: 'Kevin', lastName: 'V', avatarUrl: null, phone: null, sex: 'MALE' },
    }] as any);
    (prismaMock.tournamentLogEntry.findMany as jest.Mock).mockResolvedValue([] as any);
    (prismaMock.clubMembership.findMany as jest.Mock).mockResolvedValue([] as any);

    const view = await svc.listMarkTable('club-1', 't1');

    expect(view.registrations[0].captain.sex).toBe('MALE');
    expect(view.registrations[0].partner.sex).toBe('FEMALE');
    expect(view.bench[0].sex).toBe('MALE');
    expect(view.tournament.openToWomen).toBe(false);
    expect(view.tournament.startTime).toEqual(new Date('2026-08-15T06:30:00.000Z'));
  });

  it('listMarkTable : TOURNAMENT_NOT_FOUND si autre club', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null as any);
    await expect(svc.listMarkTable('club-1', 't1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('listMarkTableLog : cap 200, plus récent d\'abord', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1' } as any);
    (prismaMock.tournamentLogEntry.findMany as jest.Mock).mockResolvedValue([]);
    await svc.listMarkTableLog('club-1', 't1');
    const arg = (prismaMock.tournamentLogEntry.findMany as jest.Mock).mock.calls[0][0];
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
    expect(arg.take).toBe(200);
  });
});

describe('table de marque — pointage', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('setPresence : écrit le côté demandé + journal CHECK_IN', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({
      id: 'r1', captainUserId: 'c1', partnerUserId: 'p1',
      captain: { firstName: 'A', lastName: 'B' }, partner: { firstName: 'C', lastName: 'D' },
    } as any);
    const tx = { tournamentRegistration: { update: jest.fn() }, tournamentLogEntry: { create: jest.fn() } };
    (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(tx));

    await svc.setPresence('club-1', 't1', 'r1', 'CAPTAIN', 'PRESENT', 'staff-1');

    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { captainPresence: 'PRESENT' } });
    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tournamentId: 't1', actorUserId: 'staff-1', kind: 'CHECK_IN' }),
    }));
  });

  it('setPresence : REGISTRATION_NOT_FOUND hors club/tournoi', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    await expect(svc.setPresence('club-1', 't1', 'r1', 'CAPTAIN', 'PRESENT', 'u1')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });

  it('markTablePromote délègue à adminPromoteRegistration puis journalise', async () => {
    const spy = jest.spyOn(svc, 'adminPromoteRegistration').mockResolvedValue({ id: 'r1' } as never);
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captain: { firstName: 'A', lastName: 'B' }, partner: { firstName: 'C', lastName: 'D' },
    } as any);
    (prismaMock.tournamentLogEntry.create as jest.Mock).mockResolvedValue({} as any);
    await svc.markTablePromote('club-1', 't1', 'r1', 'staff-1');
    expect(spy).toHaveBeenCalledWith('t1', 'r1', 'club-1');
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'PROMOTE' }),
    }));
  });

  // Non demandé par la description de tâche, ajouté pour la parité avec markTablePromote
  // (même wrapper journalisé, même risque de régression silencieuse sur le journal).
  it('markTableRemove délègue à adminRemoveRegistration puis journalise', async () => {
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({
      captain: { firstName: 'A', lastName: 'B' }, partner: { firstName: 'C', lastName: 'D' },
    } as any);
    const spy = jest.spyOn(svc, 'adminRemoveRegistration').mockResolvedValue({ id: 'r1' } as never);
    (prismaMock.tournamentLogEntry.create as jest.Mock).mockResolvedValue({} as any);
    await svc.markTableRemove('club-1', 't1', 'r1', 'staff-1');
    expect(spy).toHaveBeenCalledWith('t1', 'r1', 'club-1');
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'REMOVE' }),
    }));
  });
});

describe('table de marque — forfait & banc', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('declareForfeit : annule l\'inscription, met le coéquipier au banc, promeut l\'attente', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({
      id: 'r1', status: 'CONFIRMED', captainUserId: 'c1', partnerUserId: 'p1',
      captain: { firstName: 'Bernard', lastName: 'X' }, partner: { firstName: 'Andre', lastName: 'Y' },
    } as any);
    const tx = {
      $queryRaw: jest.fn(),
      tournamentRegistration: { update: jest.fn().mockResolvedValue({ id: 'r1' }), findFirst: jest.fn().mockResolvedValue(null) },
      tournamentBenchEntry: { create: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.declareForfeit('club-1', 't1', 'r1', 'CAPTAIN', 'staff-1');

    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r1' }, data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    expect(tx.tournamentBenchEntry.create).toHaveBeenCalledWith({
      data: { tournamentId: 't1', userId: 'p1', source: 'FORFEIT', addedById: 'staff-1' },
    });
    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'FORFEIT' }),
    }));
  });

  it('declareForfeit : REGISTRATION_NOT_FOUND hors club/tournoi/déjà annulé', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    await expect(svc.declareForfeit('club-1', 't1', 'r1', 'CAPTAIN', 'staff-1')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });

  it('addToBench : refuse un non-membre (NOT_A_MEMBER)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(svc.addToBench('club-1', 't1', 'u9', 'staff-1')).rejects.toThrow('NOT_A_MEMBER');
  });

  it('addToBench : refuse un déjà-inscrit (ALREADY_REGISTERED)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r-existing' } as any);
    await expect(svc.addToBench('club-1', 't1', 'u9', 'staff-1')).rejects.toThrow('ALREADY_REGISTERED');
  });

  it('addToBench : idempotent (ALREADY_ON_BENCH)', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    (prismaMock.tournamentBenchEntry.findUnique as jest.Mock).mockResolvedValue({ id: 'b1' } as any);
    await expect(svc.addToBench('club-1', 't1', 'u9', 'staff-1')).rejects.toThrow('ALREADY_ON_BENCH');
  });

  it('addToBench : membre éligible, pas encore inscrit → créé + journalisé', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    (prismaMock.tournamentBenchEntry.findUnique as jest.Mock).mockResolvedValue(null as any);
    prismaMock.user.findUnique.mockResolvedValue({ firstName: 'Zoé', lastName: 'K' } as any);
    const tx = { tournamentBenchEntry: { create: jest.fn() }, tournamentLogEntry: { create: jest.fn() } };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.addToBench('club-1', 't1', 'u9', 'staff-1');

    expect(tx.tournamentBenchEntry.create).toHaveBeenCalledWith({
      data: { tournamentId: 't1', userId: 'u9', source: 'WALK_IN', addedById: 'staff-1' },
    });
    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'ADD_LATE' }),
    }));
  });

  it('removeFromBench : BENCH_ENTRY_NOT_FOUND si absent', async () => {
    (prismaMock.tournamentBenchEntry.deleteMany as jest.Mock).mockResolvedValue({ count: 0 } as any);
    await expect(svc.removeFromBench('club-1', 't1', 'u9', 'staff-1')).rejects.toThrow('BENCH_ENTRY_NOT_FOUND');
  });

  it('removeFromBench : supprime l\'entrée présente', async () => {
    (prismaMock.tournamentBenchEntry.deleteMany as jest.Mock).mockResolvedValue({ count: 1 } as any);
    await expect(svc.removeFromBench('club-1', 't1', 'u9', 'staff-1')).resolves.toBeUndefined();
  });
});

describe('table de marque — remplacement', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  const baseReg = {
    id: 'r1', tournamentId: 't1', captainUserId: 'c1', partnerUserId: 'p1',
    tournament: { gender: 'MEN', openToWomen: false },
    captain: { firstName: 'Bernard', lastName: 'X', email: 'bernard@test.fr' },
    partner: { firstName: 'Andre', lastName: 'Y', email: 'andre@test.fr' },
  };

  /** Câble prisma.$transaction pour exécuter le callback avec un tx mocké minimal. Renvoie le tx pour assertions. */
  function mockTx() {
    const tx = {
      tournamentRegistration: { update: jest.fn().mockResolvedValue({ id: 'r1' }) },
      tournamentBenchEntry: { deleteMany: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    return tx;
  }

  it('replacePlayer : swap le côté CAPTAIN, présence -> PRESENT, paiement intouché, journalise', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any) // fetch de la registration ciblée
      .mockResolvedValueOnce(null as any);   // dup check : 'u9' n'est nulle part ailleurs
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u9', sex: 'MALE', firstName: 'Marc', lastName: 'Z', email: 'marc@test.fr' } as any);
    const tx = mockTx();

    await svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1');

    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'r1' }, data: { captainUserId: 'u9', captainRankPoints: null, seedWeight: null, captainPresence: 'PRESENT', convocationSentFor: null, participationAnswer: null },
    });
    expect(tx.tournamentBenchEntry.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1', userId: 'u9' } });
    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tournamentId: 't1', actorUserId: 'staff-1', kind: 'REPLACE' }),
    }));
    // Le paiement (paymentStatus/paymentDeadline) n'est JAMAIS touché par un remplacement
    // (décision de conception § « Décisions » points 2 et 4) : le seul appel d'update ne
    // doit porter aucune clé paymentStatus.
    expect(tx.tournamentRegistration.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: expect.anything() }) }),
    );
  });

  it('replacePlayer : swap le côté PARTNER également (branche symétrique)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce(null as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u9', sex: 'MALE', firstName: 'Marc', lastName: 'Z', email: 'marc@test.fr' } as any);
    const tx = mockTx();

    await svc.replacePlayer('club-1', 't1', 'r1', 'PARTNER', 'u9', 'staff-1');

    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'r1' }, data: { partnerUserId: 'u9', partnerRankPoints: null, seedWeight: null, partnerPresence: 'PRESENT', convocationSentFor: null, participationAnswer: null },
    });
    expect(tx.tournamentBenchEntry.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1', userId: 'u9' } });
  });

  // Point le plus important de cette task (cf. note d'implémenteur du plan) : sans l'email
  // réel du joueur RETIRÉ, `notifyTournamentReplacement` est un no-op silencieux
  // (`if (!opts.removedPlayer.email) return;` dans notifications.ts) et l'email ne part jamais.
  it('replacePlayer : notifie le joueur retiré avec SON email réel (pas null, pas undefined)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce(null as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u9', sex: 'MALE', firstName: 'Marc', lastName: 'Z', email: 'marc@test.fr' } as any);
    mockTx();

    await svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1');

    expect(notifyTournamentReplacement).toHaveBeenCalledWith(expect.objectContaining({
      tournamentId: 't1',
      removedPlayer: expect.objectContaining({ id: 'c1', email: 'bernard@test.fr', firstName: 'Bernard', lastName: 'X' }),
      remainingPlayerName: 'Andre Y',
    }));
    const call = (notifyTournamentReplacement as jest.Mock).mock.calls[0][0];
    expect(call.removedPlayer.email).toBe('bernard@test.fr');
    expect(call.removedPlayer.email).not.toBeNull();
    expect(call.removedPlayer.email).not.toBeUndefined();
    // Le remplaçant ET le coéquipier restant sont notifiés séparément, APRÈS le swap (même regId).
    expect(notifyTournamentRegistration).toHaveBeenCalledWith('r1', { newUserId: 'u9', removedName: expect.any(String) });
  });

  // Parité avec les méthodes sœurs de ce même bloc (setPresence, declareForfeit) : hors
  // club / hors tournoi / déjà annulée → REGISTRATION_NOT_FOUND, avant tout autre contrôle.
  it('replacePlayer : REGISTRATION_NOT_FOUND hors club/tournoi/déjà annulée', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock).mockResolvedValue(null as any);
    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });

  it('replacePlayer : refuse un non-membre (NOT_A_MEMBER)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock).mockResolvedValue(baseReg as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue(null as any);
    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1')).rejects.toThrow('NOT_A_MEMBER');
  });

  it('replacePlayer : refuse un déjà-inscrit dans ce tournoi (ALREADY_REGISTERED)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce({ id: 'r-other' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1')).rejects.toThrow('ALREADY_REGISTERED');
  });

  it('replacePlayer : composition refusée avec GENDER_MISMATCH (tableau Dames, remplaçant homme)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce({ ...baseReg, tournament: { gender: 'WOMEN', openToWomen: false } } as any)
      .mockResolvedValueOnce(null as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u9', sex: 'MALE' } as any);
    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1')).rejects.toThrow('GENDER_MISMATCH');
  });

  // Exigence explicite de la task : prouver que assertGender reçoit les sexes des DEUX côtés
  // correctement affectés (captainSex = celui qui occupe RÉELLEMENT la place capitaine après le
  // swap, partnerSex = celui qui occupe la place partenaire) — pas juste qu'une erreur sort.
  // Sexes volontairement DIFFÉRENTS (MALE/FEMALE) : une inversion captainSex<->partnerSex dans
  // l'implémentation changerait l'appel observé ci-dessous et ferait tomber ce test.
  it('replacePlayer : assertGender reçoit les sexes des DEUX côtés correctement affectés (détecte une inversion captain/partner)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce({ ...baseReg, tournament: { gender: 'WOMEN', openToWomen: false } } as any)
      .mockResolvedValueOnce(null as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    // Remplaçant (nouveau CAPTAIN, 'u9') = homme ; coéquipière conservée (partner 'p1') = femme.
    (prismaMock.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'u9', sex: 'MALE', firstName: 'Marc', lastName: 'Z', email: 'marc@test.fr' } as any) // newUser
      .mockResolvedValueOnce({ sex: 'FEMALE' } as any); // otherUser = partner existant (p1)
    const spy = jest.spyOn(svc as any, 'assertGender');

    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1')).rejects.toThrow('GENDER_MISMATCH');

    // side='CAPTAIN' : captainSex doit venir du REMPLAÇANT (MALE), partnerSex du côté conservé (FEMALE).
    expect(spy).toHaveBeenCalledWith('WOMEN', 'MALE', 'FEMALE', false);
  });

  /** Inscription en attente dont on va extraire w1 ; w2 est le partenaire qui tombe au banc. */
  const waitlisted = {
    id: 'rw', status: 'WAITLISTED', tournamentId: 't1',
    captainUserId: 'w1', partnerUserId: 'w2',
    captain: { firstName: 'Lea', lastName: 'B' },
    partner: { firstName: 'Marc', lastName: 'P' },
  };

  /** tx enrichi : la libération d'une inscription en attente passe par cancelAndPromoteTx
   *  (update de la registration libérée) et crée une entrée de banc pour le partenaire.
   *  `inTxWaitlisted` est ce que renvoie la RELECTURE SOUS VERROU (tx.tournamentRegistration.
   *  findFirst) — par défaut la même inscription que la pré-vérification hors-transaction, mais
   *  un appelant peut le faire diverger pour simuler une inscription devenue périmée ENTRE la
   *  pré-vérification et l'acquisition du verrou (cf. test de revalidation post-FOR UPDATE). */
  function mockTxWithRelease(inTxWaitlisted: unknown = waitlisted) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      tournamentRegistration: {
        update: jest.fn().mockResolvedValue({ id: 'rw', captainUserId: 'w1', partnerUserId: 'w2' }),
        findFirst: jest.fn().mockResolvedValue(inTxWaitlisted),
      },
      tournamentBenchEntry: { deleteMany: jest.fn(), create: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    return tx;
  }

  function mockReleaseHappyPath() {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)      // registration cible
      .mockResolvedValueOnce({ id: 'rw' } as any) // dup check : w1 est ailleurs
      .mockResolvedValueOnce(waitlisted as any);  // resolution de l'inscription a liberer
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'w1', sex: 'MALE', firstName: 'Lea', lastName: 'B', email: 'lea@test.fr' } as any);
    (prismaMock.tournament.findUnique as jest.Mock).mockResolvedValue({ requirePrepayment: false } as any);
  }

  it('replacePlayer + releaseWaitlistedRegId : annule l\'inscription en attente et banque le partenaire', async () => {
    mockReleaseHappyPath();
    const tx = mockTxWithRelease();

    await svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1', { releaseWaitlistedRegId: 'rw' });

    // 1. l'inscription en attente passe CANCELLED
    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'rw' }, data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    // 2. le partenaire reste (w2) atterrit au banc avec la bonne origine
    expect(tx.tournamentBenchEntry.create).toHaveBeenCalledWith({
      data: { tournamentId: 't1', userId: 'w2', source: 'WAITLIST_RELEASED', addedById: 'staff-1' },
    });
    // 3. le remplacement lui-meme a bien eu lieu sur la place ciblee
    expect(tx.tournamentRegistration.update).toHaveBeenCalledWith({
      where: { id: 'r1' }, data: { captainUserId: 'w1', captainRankPoints: null, seedWeight: null, captainPresence: 'PRESENT', convocationSentFor: null, participationAnswer: null },
    });
  });

  it('replacePlayer + releaseWaitlistedRegId : AUCUNE promotion en cascade (la place n\'etait pas occupee)', async () => {
    mockReleaseHappyPath();
    const tx = mockTxWithRelease();

    await svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1', { releaseWaitlistedRegId: 'rw' });

    // cancelAndPromoteTx ne cherche un suivant a promouvoir que si wasConfirmed === true : le
    // SEUL appel a tx.tournamentRegistration.findFirst est notre relecture sous verrou (celle
    // qui determine qui va au banc) — jamais un second appel pour chercher un suivant a promouvoir.
    expect(tx.tournamentRegistration.findFirst).toHaveBeenCalledTimes(1);
  });

  // Concurrence : deux J/A pourraient viser la MÊME inscription en attente au même instant.
  // La pré-vérification hors-transaction peut la voir encore WAITLISTED, mais entre ce moment
  // et l'acquisition du verrou `FOR UPDATE`, une autre transaction a pu déjà la libérer. Seule
  // la relecture SOUS LE VERROU fait foi : si elle ne matche plus, on refuse — jamais de bench
  // entry fondée sur une lecture périmée.
  it('replacePlayer + releaseWaitlistedRegId : revalidation sous le verrou — refuse si l\'inscription a changé entre la pré-vérification et le FOR UPDATE', async () => {
    mockReleaseHappyPath(); // pré-vérification OK : voit encore 'rw' en WAITLISTED avec w1 dedans
    const tx = mockTxWithRelease(null); // mais la relecture SOUS LE VERROU ne la retrouve plus (libérée entre-temps)

    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1', { releaseWaitlistedRegId: 'rw' }))
      .rejects.toThrow('ALREADY_REGISTERED');

    // Le verrou a bien été acquis avant de constater l'obsolescence...
    expect(tx.$queryRaw).toHaveBeenCalled();
    // ...mais aucune mutation n'a eu lieu : ni l'annulation de 'rw', ni le remplacement lui-même.
    expect(tx.tournamentRegistration.update).not.toHaveBeenCalled();
    expect(tx.tournamentBenchEntry.create).not.toHaveBeenCalled();
  });

  it('replacePlayer + releaseWaitlistedRegId : refuse une inscription CONFIRMED', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce({ id: 'rw' } as any)
      .mockResolvedValueOnce({ ...waitlisted, status: 'CONFIRMED' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'w1', sex: 'MALE', firstName: 'Lea', lastName: 'B', email: 'lea@test.fr' } as any);

    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1', { releaseWaitlistedRegId: 'rw' }))
      .rejects.toThrow('ALREADY_REGISTERED');
  });

  it('replacePlayer + releaseWaitlistedRegId : refuse une inscription ne contenant pas le remplacant', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce({ id: 'rw' } as any)
      .mockResolvedValueOnce(null as any); // le findFirst gardé (id + tournamentId + WAITLISTED + contient w1) ne matche pas
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'w1', sex: 'MALE', firstName: 'Lea', lastName: 'B', email: 'lea@test.fr' } as any);

    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1', { releaseWaitlistedRegId: 'rw' }))
      .rejects.toThrow('ALREADY_REGISTERED');
  });

  it('replacePlayer sans option : ALREADY_REGISTERED inchange (non-regression)', async () => {
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any)
      .mockResolvedValueOnce({ id: 'rw' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    await expect(svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'w1', 'staff-1'))
      .rejects.toThrow('ALREADY_REGISTERED');
  });
});

describe('table de marque — appariement & tardif', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  function mockTournament(overrides: Record<string, unknown> = {}) {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', clubId: 'club-1', gender: 'MEN', openToWomen: true, status: 'PUBLISHED', maxTeams: 12, requirePrepayment: false,
      ...overrides,
    } as any);
  }

  /** Mocke la paire ua/ub comme 2 hommes membres ACTIVE (chemin nominal). */
  function mockEligiblePair() {
    (prismaMock.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'ua', sex: 'MALE', firstName: 'A', lastName: 'B' } as any)
      .mockResolvedValueOnce({ id: 'ub', sex: 'MALE', firstName: 'C', lastName: 'D' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
  }

  /** Câble prisma.$transaction pour exécuter le callback avec un tx mocké. `registrationOverrides` ne remplace que les clés fournies. */
  function mockTx(registrationOverrides: Record<string, any> = {}) {
    const tx = {
      $queryRaw: jest.fn(),
      tournamentRegistration: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(5),
        create: jest.fn().mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' }),
        ...registrationOverrides,
      },
      tournamentBenchEntry: { deleteMany: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    return tx;
  }

  it('pairFromBench : crée une inscription CONFIRMED si place libre, sort les 2 du banc', async () => {
    mockTournament();
    mockEligiblePair();
    const tx = mockTx();

    const reg = await svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1');

    expect(tx.tournamentRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tournamentId: 't1', captainUserId: 'ua', partnerUserId: 'ub', status: 'CONFIRMED' }),
    }));
    expect(tx.tournamentBenchEntry.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1', userId: { in: ['ua', 'ub'] } } });
    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'PAIR' }),
    }));
    expect(reg.id).toBe('r-new');
  });

  it('pairFromBench : WAITLISTED si complet', async () => {
    mockTournament({ maxTeams: 2 });
    mockEligiblePair();
    mockTx({ count: jest.fn().mockResolvedValue(2), create: jest.fn().mockResolvedValue({ id: 'r-new', status: 'WAITLISTED' }) });

    const reg = await svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1');

    expect(reg.status).toBe('WAITLISTED');
  });

  it('pairFromBench : épreuve payante -> DUE + holdDeadline', async () => {
    mockTournament({ requirePrepayment: true });
    mockEligiblePair();
    const tx = mockTx({ count: jest.fn().mockResolvedValue(1) });

    await svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1');

    const createArg = tx.tournamentRegistration.create.mock.calls[0][0];
    expect(createArg.data.paymentStatus).toBe('DUE');
    expect(createArg.data.paymentDeadline).toBeInstanceOf(Date);
  });

  it('addLateRegistration : même chemin sans passer par le banc (pas de retrait du banc)', async () => {
    mockTournament();
    mockEligiblePair();
    const tx = mockTx({ count: jest.fn().mockResolvedValue(0) });

    await svc.addLateRegistration('club-1', 't1', 'ua', 'ub', 'staff-1');

    expect(tx.tournamentLogEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: 'ADD_LATE' }),
    }));
    expect(tx.tournamentBenchEntry.deleteMany).not.toHaveBeenCalled();
  });

  it('pairFromBench : lève PARTNER_IS_SELF si les 2 ids sont identiques', async () => {
    mockTournament();
    await expect(svc.pairFromBench('club-1', 't1', 'ua', 'ua', 'staff-1')).rejects.toThrow('PARTNER_IS_SELF');
  });

  it('pairFromBench : lève TOURNAMENT_NOT_FOUND si le tournoi appartient à un autre club', async () => {
    mockTournament({ clubId: 'club-other' });
    await expect(svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('pairFromBench : lève TOURNAMENT_NOT_OPEN si le tournoi n\'est pas PUBLISHED (pas de gate deadline)', async () => {
    mockTournament({ status: 'DRAFT' });
    await expect(svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1')).rejects.toThrow('TOURNAMENT_NOT_OPEN');
  });

  it('pairFromBench : lève NOT_A_MEMBER si un des deux n\'est pas membre actif du club', async () => {
    mockTournament();
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue(null as any);
    await expect(svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1')).rejects.toThrow('NOT_A_MEMBER');
  });

  it('pairFromBench : lève GENDER_MISMATCH si la composition ne respecte pas le tableau', async () => {
    mockTournament({ gender: 'WOMEN', openToWomen: false });
    (prismaMock.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'ua', sex: 'MALE', firstName: 'A', lastName: 'B' } as any)
      .mockResolvedValueOnce({ id: 'ub', sex: 'FEMALE', firstName: 'C', lastName: 'D' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    await expect(svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1')).rejects.toThrow('GENDER_MISMATCH');
  });
});

// Réglage de contact du J/A (par club, sur ClubMembership — miroir de isReferee).
// Les canaux sont INDÉPENDANTS et cumulables : une coordonnée renseignée vaut case cochée,
// une coordonnée vidée décoche son canal.
describe('réglage de contact du J/A (fenêtre + canaux cumulables)', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  /** Une ligne d'adhésion telle que la rend le `select` du réglage. */
  const row = (over: Record<string, unknown> = {}) => ({
    refereeContactPolicy: 'ALWAYS', refereeContactMessaging: true,
    refereeContactPhone: null, refereeContactEmail: null, ...over,
  });
  const current = (over: Record<string, unknown> = {}) =>
    prismaMock.clubMembership.findUnique.mockResolvedValue(row(over) as any);
  const written = () => (prismaMock.clubMembership.update as jest.Mock).mock.calls[0][0].data;

  it('GET rend la fenêtre, les trois canaux et les suggestions du profil', async () => {
    current({ refereeContactPhone: '06 12 34 56 78', refereeContactEmail: 'ja@palova.fr' });
    prismaMock.user.findUnique.mockResolvedValue({ phone: '06 99 99 99 99', email: 'perso@palova.fr' } as any);

    await expect(svc.getRefereeContactPolicy('club-demo', 'u1')).resolves.toEqual({
      policy: 'ALWAYS',
      messaging: true,
      phone: '06 12 34 56 78',
      email: 'ja@palova.fr',
      suggested: { phone: '06 99 99 99 99', email: 'perso@palova.fr' },
    });
    const arg = (prismaMock.clubMembership.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ userId_clubId: { userId: 'u1', clubId: 'club-demo' } });
    // `prismaMock` est un mockDeep : il IGNORE le `select`. Sans cette assertion, en retirer une
    // colonne laisserait la suite verte alors qu'en production le canal vaudrait `undefined`.
    expect(arg.select).toMatchObject({
      refereeContactMessaging: true, refereeContactPhone: true, refereeContactEmail: true,
    });
  });

  it('GET retombe sur les défauts quand rien n’a jamais été réglé', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    prismaMock.user.findUnique.mockResolvedValue({ phone: null, email: 'ja@palova.fr' } as any);

    await expect(svc.getRefereeContactPolicy('club-demo', 'u1')).resolves.toEqual({
      policy: 'AFTER_DEADLINE', messaging: true, phone: null, email: null,
      suggested: { phone: null, email: 'ja@palova.fr' },
    });
  });

  // Sans cette assertion sur le `data`, une inversion de cible (écrire la policy ailleurs)
  // passerait toute la suite.
  it('PATCH { policy } seul écrit la policy et rend l’état à jour', async () => {
    current({ refereeContactPolicy: 'AFTER_DEADLINE', refereeContactPhone: '06 12 34 56 78' });
    prismaMock.clubMembership.update.mockResolvedValue(
      row({ refereeContactPhone: '06 12 34 56 78' }) as any);

    await expect(svc.setRefereeContact('club-demo', 'u1', { policy: 'ALWAYS' })).resolves.toEqual({
      policy: 'ALWAYS', messaging: true, phone: '06 12 34 56 78', email: null,
    });
    expect(prismaMock.clubMembership.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_clubId: { userId: 'u1', clubId: 'club-demo' } },
        data: { refereeContactPolicy: 'ALWAYS' },
      }),
    );
  });

  // Branche « rien à écrire » — c'est elle qui rend silencieuse une clé mal orthographiée
  // dans le body : mieux vaut l'ancrer par un test qu'en parler dans un commentaire.
  it('patch vide : aucune écriture, l’état courant est rendu tel quel', async () => {
    current({ refereeContactPhone: '06 12 34 56 78' });

    await expect(svc.setRefereeContact('club-demo', 'u1', {})).resolves.toEqual({
      policy: 'ALWAYS', messaging: true, phone: '06 12 34 56 78', email: null,
    });
    expect(prismaMock.clubMembership.update).not.toHaveBeenCalled();
  });

  // Garde anti-« PATCH 200 silencieux » : un patch mono-champ doit écrire CE champ, seul.
  it('PATCH { email } seul n’écrit que l’email', async () => {
    current();
    prismaMock.clubMembership.update.mockResolvedValue(row({ refereeContactEmail: 'ja@palova.fr' }) as any);

    await svc.setRefereeContact('club-demo', 'u1', { email: 'ja@palova.fr' });

    expect(written()).toEqual({ refereeContactEmail: 'ja@palova.fr' });
  });

  // Le cœur de la demande : plusieurs canaux à la fois, sans exclusivité.
  it('cumule messagerie et email en un seul patch', async () => {
    current({ refereeContactMessaging: false });
    prismaMock.clubMembership.update.mockResolvedValue(
      row({ refereeContactEmail: 'ja@palova.fr' }) as any);

    await expect(svc.setRefereeContact('club-demo', 'u1', { messaging: true, email: 'ja@palova.fr' }))
      .resolves.toEqual({ policy: 'ALWAYS', messaging: true, phone: null, email: 'ja@palova.fr' });
    expect(written()).toEqual({ refereeContactMessaging: true, refereeContactEmail: 'ja@palova.fr' });
  });

  // Vider une coordonnée décoche son canal — il n'y a pas d'autre geste pour le faire, donc
  // pas d'état « coché mais vide » à rattraper.
  it('vider une coordonnée décoche ce canal-là, sans toucher aux autres', async () => {
    current({ refereeContactPhone: '06 12 34 56 78', refereeContactEmail: 'ja@palova.fr' });
    prismaMock.clubMembership.update.mockResolvedValue(
      row({ refereeContactEmail: 'ja@palova.fr' }) as any);

    await svc.setRefereeContact('club-demo', 'u1', { phone: '' });

    expect(written()).toEqual({ refereeContactPhone: null });
  });

  // C'est le bug d'origine, désormais impossible à ENREGISTRER : chaque canal a sa colonne,
  // et chaque coordonnée est validée contre SON format.
  it('refuse un email dans le téléphone, et un téléphone dans l’email', async () => {
    current();
    await expect(svc.setRefereeContact('club-demo', 'u1', { phone: 'ja@palova.fr' }))
      .rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.setRefereeContact('club-demo', 'u1', { email: '06 12 34 56 78' }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubMembership.update).not.toHaveBeenCalled();
  });

  it('refuse une policy inconnue ou un `messaging` non booléen', async () => {
    current();
    await expect(svc.setRefereeContact('club-demo', 'u1', { policy: 'SOMETIMES' })).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.setRefereeContact('club-demo', 'u1', { messaging: 'oui' })).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubMembership.update).not.toHaveBeenCalled();
  });
});

// La porte du bouton « Contacter le J/A » : inscrit non-annulé + J/A désigné + politique
// re-vérifiée serveur. Le userId du J/A ne sort de cette méthode que contact autorisé.
describe('assertRefereeContactable — porte du contact J/A', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  const PAST = new Date('2000-01-01T00:00:00Z'), FUTURE = new Date('2099-01-01T00:00:00Z');
  const mockT = (over: Record<string, unknown> = {}) => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      status: 'PUBLISHED', clubId: 'club-1', refereeUserId: 'u-ref',
      registrationDeadline: PAST, club: { slug: 'demo' }, ...over,
    } as any);
  };
  const mockReg = (found: boolean) =>
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(found ? ({ id: 'r1' } as any) : null);
  const membership = (over: Record<string, unknown> = {}) =>
    prismaMock.clubMembership.findUnique.mockResolvedValue({
      status: 'ACTIVE', isReferee: true, refereeContactPolicy: 'AFTER_DEADLINE',
      refereeContactMessaging: true, refereeContactPhone: null, refereeContactEmail: null, ...over,
    } as any);

  it('tournoi introuvable → TOURNAMENT_NOT_FOUND', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(null as any);
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('tournoi DRAFT → TOURNAMENT_NOT_FOUND (pas de fuite d\'existence)', async () => {
    mockT({ status: 'DRAFT' });
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('viewer non inscrit → NOT_REGISTERED, la membership n\'est jamais lue', async () => {
    mockT(); mockReg(false);
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('NOT_REGISTERED');
    expect(prismaMock.clubMembership.findUnique).not.toHaveBeenCalled();
  });

  it('le comptage d\'inscription exclut les annulées et couvre capitaine OU partenaire', async () => {
    mockT(); mockReg(true); membership();
    await svc.assertRefereeContactable('t1', 'me');
    const arg = (prismaMock.tournamentRegistration.findFirst as jest.Mock).mock.calls[0][0];
    expect(arg.where.status).toEqual({ not: 'CANCELLED' });
    expect(arg.where.OR).toEqual([{ captainUserId: 'me' }, { partnerUserId: 'me' }]);
  });

  it('pas de J/A désigné → TOURNAMENT_NO_REFEREE', async () => {
    mockT({ refereeUserId: null }); mockReg(true);
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('TOURNAMENT_NO_REFEREE');
  });

  it('politique NEVER → REFEREE_NOT_CONTACTABLE', async () => {
    mockT(); mockReg(true); membership({ refereeContactPolicy: 'NEVER' });
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('REFEREE_NOT_CONTACTABLE');
  });

  it('AFTER_DEADLINE avant clôture → REFEREE_NOT_CONTACTABLE', async () => {
    mockT({ registrationDeadline: FUTURE }); mockReg(true); membership();
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('REFEREE_NOT_CONTACTABLE');
  });

  it('facette retirée → REFEREE_NOT_CONTACTABLE (kill-switch)', async () => {
    mockT(); mockReg(true); membership({ isReferee: false });
    await expect(svc.assertRefereeContactable('t1', 'me')).rejects.toThrow('REFEREE_NOT_CONTACTABLE');
  });

  // Égalité STRICTE : c'est elle qui garantit que rien d'autre que ces trois champs ne sort de
  // la porte (les coordonnées du J/A n'ont pas à voyager plus loin que ses appelants).
  it('contact autorisé → renvoie refereeUserId + clubSlug + les canaux ouverts', async () => {
    mockT(); mockReg(true); membership();
    await expect(svc.assertRefereeContactable('t1', 'me')).resolves.toEqual({
      refereeUserId: 'u-ref', clubSlug: 'demo',
      channels: { messaging: true, phone: null, email: null },
    });
  });

  // La membership consultée doit être celle du J/A (refereeUserId), jamais celle de
  // l'appelant (meId) — un swap silencieux vérifierait la facette du mauvais joueur.
  it('interroge la membership du J/A (refereeUserId+clubId), jamais celle de l\'appelant', async () => {
    mockT(); mockReg(true); membership();
    await svc.assertRefereeContactable('t1', 'me');
    const arg = (prismaMock.clubMembership.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ userId_clubId: { userId: 'u-ref', clubId: 'club-1' } });
    // `prismaMock` est un mockDeep : il IGNORE le `select` et rend ce que le helper a posé.
    // Sans cette assertion, retirer une colonne du select laisserait toute la suite verte alors
    // qu'en production le canal vaudrait `undefined` — la lecture comme la porte DM
    // répondraient 409 à tout le monde.
    expect(arg.select).toMatchObject({
      refereeContactMessaging: true, refereeContactPhone: true, refereeContactEmail: true,
    });
  });

  // Les canaux se greffent sur les mêmes gardes : on réutilise les montages ci-dessus et on ne
  // fait varier que les canaux ouverts par le J/A.
  describe('getRefereeContact / assertRefereeDmAllowed', () => {
    const armChannels = (over: Record<string, unknown>) => {
      mockT(); mockReg(true);
      membership({ refereeContactPolicy: 'ALWAYS', ...over });
    };

    it('rend les canaux ouverts à un inscrit', async () => {
      armChannels({ refereeContactPhone: '06 12 34 56 78' });
      await expect(svc.getRefereeContact('t1', 'me'))
        .resolves.toEqual({ messaging: true, phone: '06 12 34 56 78', email: null });
    });

    // Le cœur de la demande : plusieurs moyens à la fois, tous rendus d'un coup.
    it('rend TOUS les canaux ouverts, pas seulement le premier', async () => {
      armChannels({ refereeContactPhone: '06 12 34 56 78', refereeContactEmail: 'ja@palova.fr' });
      await expect(svc.getRefereeContact('t1', 'me'))
        .resolves.toEqual({ messaging: true, phone: '06 12 34 56 78', email: 'ja@palova.fr' });
    });

    // Aucun canal ouvert = injoignable, même si la politique et la facette l'autorisent : la
    // fiche retombera sur le contact du club.
    it('refuse quand le J/A n\'a ouvert aucun canal', async () => {
      armChannels({ refereeContactMessaging: false });
      await expect(svc.getRefereeContact('t1', 'me')).rejects.toThrow('REFEREE_NOT_CONTACTABLE');
    });

    it('un seul canal ouvert suffit à être joignable', async () => {
      armChannels({ refereeContactMessaging: false, refereeContactEmail: 'ja@palova.fr' });
      await expect(svc.getRefereeContact('t1', 'me'))
        .resolves.toEqual({ messaging: false, phone: null, email: 'ja@palova.fr' });
    });

    it('refuse un non-inscrit, comme la porte DM', async () => {
      armChannels({ refereeContactPhone: '06 12 34 56 78' });
      mockReg(false);
      await expect(svc.getRefereeContact('t1', 'me')).rejects.toThrow('NOT_REGISTERED');
    });

    // Décocher la messagerie ferme la porte DM, même si le J/A reste joignable autrement.
    it('assertRefereeDmAllowed refuse quand la messagerie est décochée', async () => {
      armChannels({ refereeContactMessaging: false, refereeContactPhone: '06 12 34 56 78' });
      await expect(svc.assertRefereeDmAllowed('t1', 'me')).rejects.toThrow('REFEREE_NOT_CONTACTABLE');
    });

    it('assertRefereeDmAllowed rend l\'identité quand la messagerie est cochée', async () => {
      armChannels({ refereeContactPhone: '06 12 34 56 78' });
      await expect(svc.assertRefereeDmAllowed('t1', 'me'))
        .resolves.toEqual({ refereeUserId: 'u-ref', clubSlug: 'demo' });
    });
  });
});

// Task 7 groupe-chat-post-clôture : synchronisation best-effort du groupe de chat du tournoi
// sur les 6 points d'intégration (promotion/retrait/annulation/forfait/remplacement/appariement).
// Chaque test reprend le montage prisma d'un test frère déjà prouvé correct pour cette méthode
// (cf. describes ci-dessus) et ajoute uniquement l'assertion groupChatService.
describe('tournament.service — synchronisation groupe de chat', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('adminPromoteRegistration (gratuit) appelle syncPromotion avec les 2 joueurs du binôme', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any); // findClubRegistration
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', captainUserId: 'captain', partnerUserId: 'partner' } as any);

    await svc.adminPromoteRegistration('t1', 'r1', 'club-demo');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('tournament', 't1', 'captain', 'partner');
  });

  it('adminRemoveRegistration appelle syncRemoval avec les 2 joueurs retirés', async () => {
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any) // dans la tx
      .mockResolvedValueOnce(null as any); // recherche du suivant WAITLISTED (cancelAndPromoteTx) : aucun
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);

    await svc.adminRemoveRegistration('t1', 'r1', 'club-demo');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
  });

  it('adminRemoveRegistration : si quelqu’un est auto-promu, appelle aussi syncPromotion pour lui', async () => {
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any) // dans la tx
      .mockResolvedValueOnce({ id: 'r2' } as any); // 1er en attente -> promu
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.update
      .mockResolvedValueOnce({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any) // annulation de r1
      .mockResolvedValueOnce({ id: 'r2', status: 'CONFIRMED' } as any); // promotion de r2 dans la tx
    // Tournoi gratuit (requirePrepayment: false) → passe par notifyCancellation, qui relit r2
    // (même prismaMock ici, hors tx) pour son captain/partner avant de synchroniser le chat.
    prismaMock.tournamentRegistration.findUnique.mockResolvedValue({ tournamentId: 't1', captainUserId: 'c2', partnerUserId: 'p2' } as any);

    await svc.adminRemoveRegistration('t1', 'r1', 'club-demo');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('tournament', 't1', 'c2', 'p2');
  });

  it('updateTournament(status: CANCELLED) appelle syncCancellation', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1', status: 'PUBLISHED', entryFee: 12, requirePrepayment: false } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any); // refundAllPaidRegistrations : rien à rembourser

    await svc.updateTournament('t1', 'club-demo', { status: 'CANCELLED' } as any);

    expect(groupChatService.syncCancellation).toHaveBeenCalledWith('tournament', 't1');
  });

  it('declareForfeit appelle syncRemoval pour le binôme annulé', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({
      id: 'r1', status: 'CONFIRMED', captainUserId: 'c1', partnerUserId: 'p1',
      captain: { firstName: 'Bernard', lastName: 'X' }, partner: { firstName: 'Andre', lastName: 'Y' },
    } as any);
    const tx = {
      $queryRaw: jest.fn(),
      tournamentRegistration: {
        update: jest.fn().mockResolvedValue({ id: 'r1', captainUserId: 'c1', partnerUserId: 'p1' }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      tournamentBenchEntry: { create: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.declareForfeit('club-1', 't1', 'r1', 'CAPTAIN', 'staff-1');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
  });

  it('replacePlayer appelle syncRemoval pour l’ancien joueur et syncPromotion pour le nouveau', async () => {
    const baseReg = {
      id: 'r1', tournamentId: 't1', captainUserId: 'c1', partnerUserId: 'p1',
      tournament: { gender: 'MEN', openToWomen: false },
      captain: { firstName: 'Bernard', lastName: 'X', email: 'bernard@test.fr' },
      partner: { firstName: 'Andre', lastName: 'Y', email: 'andre@test.fr' },
    };
    (prismaMock.tournamentRegistration.findFirst as jest.Mock)
      .mockResolvedValueOnce(baseReg as any) // fetch de la registration ciblée
      .mockResolvedValueOnce(null as any);   // dup check : 'u9' n'est nulle part ailleurs
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u9', sex: 'MALE', firstName: 'Marc', lastName: 'Z', email: 'marc@test.fr' } as any);
    const tx = {
      tournamentRegistration: { update: jest.fn().mockResolvedValue({ id: 'r1' }) },
      tournamentBenchEntry: { deleteMany: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.replacePlayer('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'staff-1');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1');
    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('tournament', 't1', 'u9');
  });

  it('pairFromBench (place libre) appelle syncPromotion pour les 2 joueurs appariés', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', clubId: 'club-1', gender: 'MEN', openToWomen: true, status: 'PUBLISHED', maxTeams: 12, requirePrepayment: false,
    } as any);
    (prismaMock.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'ua', sex: 'MALE', firstName: 'A', lastName: 'B' } as any)
      .mockResolvedValueOnce({ id: 'ub', sex: 'MALE', firstName: 'C', lastName: 'D' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    const tx = {
      $queryRaw: jest.fn(),
      tournamentRegistration: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(5),
        create: jest.fn().mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' }),
      },
      tournamentBenchEntry: { deleteMany: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('tournament', 't1', 'ua', 'ub');
  });

  it('pairFromBench (complet) n’appelle PAS syncPromotion (WAITLISTED)', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', clubId: 'club-1', gender: 'MEN', openToWomen: true, status: 'PUBLISHED', maxTeams: 2, requirePrepayment: false,
    } as any);
    (prismaMock.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'ua', sex: 'MALE', firstName: 'A', lastName: 'B' } as any)
      .mockResolvedValueOnce({ id: 'ub', sex: 'MALE', firstName: 'C', lastName: 'D' } as any);
    (prismaMock.clubMembership.findUnique as jest.Mock).mockResolvedValue({ status: 'ACTIVE' } as any);
    const tx = {
      $queryRaw: jest.fn(),
      tournamentRegistration: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(2),
        create: jest.fn().mockResolvedValue({ id: 'r-new', status: 'WAITLISTED' }),
      },
      tournamentBenchEntry: { deleteMany: jest.fn() },
      tournamentLogEntry: { create: jest.fn() },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));

    await svc.pairFromBench('club-1', 't1', 'ua', 'ub', 'staff-1');

    expect(groupChatService.syncPromotion).not.toHaveBeenCalled();
  });

  // Revue holistique post-Task 18 (gap 1, 2e moitié) : une DUE incluse au groupe à la clôture
  // (encore dans son délai) qui expire ensuite doit en sortir — sinon fuite « membre fantôme ».
  // releaseExpiredRegistration n'était testé nulle part pour son chemin complet (seuls les
  // retours anticipés vivent dans jobs/__tests__/cleanup.job.test.ts).
  describe('releaseExpiredRegistration — synchro groupe de chat (gap 1)', () => {
    it('sans promotion (liste d’attente vide) : notifyCancellation appelle syncRemoval pour le binôme expiré', async () => {
      prismaMock.tournamentRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', tournamentId: 't1', tournament: { requirePrepayment: true } } as any) // fetch initial
        .mockResolvedValueOnce({ tournamentId: 't1', captainUserId: 'c1', partnerUserId: 'p1' } as any); // re-fetch dans notifyCancellation
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);
      prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any); // pas de WAITLISTED

      await svc.releaseExpiredRegistration('r1');

      expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
    });

    // Scénario réel du gap : tournoi payant + liste d'attente → ce chemin court-circuite
    // notifyCancellation (pour ne pas doubler la notif de promotion), donc syncRemoval pour
    // l'expiré doit être appelé explicitement à cet endroit précis (pas via notifyCancellation).
    it('avec promotion (tournoi payant) : appelle quand même syncRemoval pour le binôme expiré', async () => {
      prismaMock.tournamentRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', tournamentId: 't1', tournament: { requirePrepayment: true } } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.tournamentRegistration.update.mockResolvedValueOnce({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);
      prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // 1er WAITLISTED promu

      await svc.releaseExpiredRegistration('r1');

      expect(groupChatService.syncRemoval).toHaveBeenCalledWith('tournament', 't1', 'c1', 'p1');
    });

    it('un rejet de syncRemoval ne fait pas échouer la libération (best-effort)', async () => {
      prismaMock.tournamentRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', tournamentId: 't1', tournament: { requirePrepayment: true } } as any)
        .mockResolvedValueOnce({ tournamentId: 't1', captainUserId: 'c1', partnerUserId: 'p1' } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.tournamentRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', captainUserId: 'c1', partnerUserId: 'p1' } as any);
      prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
      (groupChatService.syncRemoval as jest.Mock).mockRejectedValueOnce(new Error('boom'));

      await expect(svc.releaseExpiredRegistration('r1')).resolves.toBeUndefined();
    });
  });
});

describe('gardes DRAW_RUNNING — le tableau lancé fige la composition', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('register refuse quand le tableau est RUNNING', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ drawStatus: 'RUNNING' }) as any);
    await expect(svc.register('t1', 'captain', 'partner')).rejects.toThrow('DRAW_RUNNING');
  });

  it('register refuse aussi quand le tableau est COMPLETED', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ drawStatus: 'COMPLETED' }) as any);
    await expect(svc.register('t1', 'captain', 'partner')).rejects.toThrow('DRAW_RUNNING');
  });

  it('changePartner refuse', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ drawStatus: 'RUNNING' }) as any);
    await expect(svc.changePartner('t1', 'captain', 'partner')).rejects.toThrow('DRAW_RUNNING');
  });

  it('cancelRegistration refuse', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: false, drawStatus: 'RUNNING' } as any);
    await expect(svc.cancelRegistration('t1', 'captain')).rejects.toThrow('DRAW_RUNNING');
  });

  it('adminPromoteRegistration refuse', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false, drawStatus: 'RUNNING' } as any);
    await expect(svc.adminPromoteRegistration('t1', 'r1', 'club-demo')).rejects.toThrow('DRAW_RUNNING');
  });

  it('adminRemoveRegistration refuse', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false, drawStatus: 'RUNNING' } as any);
    await expect(svc.adminRemoveRegistration('t1', 'r1', 'club-demo')).rejects.toThrow('DRAW_RUNNING');
  });

  it('declareForfeit refuse (le forfait passe par le score du match une fois le tableau lancé)', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({
      id: 'r1', status: 'CONFIRMED', captainUserId: 'c1', partnerUserId: 'p1',
      captain: { firstName: 'A', lastName: 'B' }, partner: { firstName: 'C', lastName: 'D' },
    } as any);
    prismaMock.tournament.findUnique.mockResolvedValue({ requirePrepayment: false, drawStatus: 'RUNNING' } as any);
    await expect(svc.declareForfeit('club-demo', 't1', 'r1', 'CAPTAIN', 'actor')).rejects.toThrow('DRAW_RUNNING');
  });

  it('pairFromBench et addLateRegistration refusent', async () => {
    prismaMock.tournament.findUnique.mockResolvedValue(tournament({ drawStatus: 'RUNNING' }) as any);
    await expect(svc.pairFromBench('club-demo', 't1', 'u1', 'u2', 'actor')).rejects.toThrow('DRAW_RUNNING');
    await expect(svc.addLateRegistration('club-demo', 't1', 'u1', 'u2', 'actor')).rejects.toThrow('DRAW_RUNNING');
  });

  it('replacePlayer PASSE pendant RUNNING (décision : le remplacement coule dans le tableau)', async () => {
    prismaMock.tournamentRegistration.findFirst
      .mockResolvedValueOnce({
        id: 'r1', captainUserId: 'c1', partnerUserId: 'p1',
        tournament: { gender: 'MEN', openToWomen: true },
        captain: { firstName: 'A', lastName: 'B', email: 'a@b.fr' },
        partner: { firstName: 'C', lastName: 'D', email: 'c@d.fr' },
      } as any)
      .mockResolvedValueOnce(null as any); // pas de doublon
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.user.findUnique.mockImplementation((args: any) => {
      if (args.where.id === 'new') return Promise.resolve({ id: 'new', sex: 'MALE', firstName: 'N', lastName: 'V', email: 'n@v.fr' }) as any;
      return Promise.resolve({ sex: 'MALE' }) as any;
    });
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    await expect(svc.replacePlayer('club-demo', 't1', 'r1', 'CAPTAIN', 'new', 'actor')).resolves.toBeUndefined();
  });

  it('listMarkTable sélectionne et expose drawStatus', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', name: 'T', category: 'P100', gender: 'MEN', maxTeams: 8, groupChatEnabled: true, drawStatus: 'RUNNING',
    } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);
    prismaMock.tournamentBenchEntry.findMany.mockResolvedValue([] as any);
    prismaMock.tournamentLogEntry.findMany.mockResolvedValue([] as any);
    const view = await svc.listMarkTable('club-demo', 't1');
    expect(view.tournament.drawStatus).toBe('RUNNING');
    expect(prismaMock.tournament.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ drawStatus: true }) }),
    );
  });
});

describe('TournamentService.assertContactableParticipant', () => {
  let svc: TournamentService;
  beforeEach(() => { jest.clearAllMocks(); svc = new TournamentService(); });

  it('renvoie le slug du club pour un inscrit non annulé', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'padel-arena-paris' } as any);
    await expect(svc.assertContactableParticipant('club-1', 't1', 'u2')).resolves.toBe('padel-arena-paris');
    expect(prismaMock.tournamentBenchEntry.findFirst).not.toHaveBeenCalled();
  });

  // ⚠️ Le cœur du geste : un joueur dont le binôme a déclaré forfait a une inscription
  // CANCELLED, un retardataire n'en a jamais eu — et ce sont précisément ceux que le J/A
  // doit joindre. Une garde limitée aux inscrits ferait échouer le ✉ du vivier sur eux.
  it('accepte un joueur du BANC, sans aucune inscription active', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    prismaMock.tournamentBenchEntry.findFirst.mockResolvedValue({ id: 'be1' } as any);
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'padel-arena-paris' } as any);
    await expect(svc.assertContactableParticipant('club-1', 't1', 'u2')).resolves.toBe('padel-arena-paris');
  });

  it('refuse un tiers : ni inscrit, ni au banc', async () => {
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    prismaMock.tournamentBenchEntry.findFirst.mockResolvedValue(null as any);
    await expect(svc.assertContactableParticipant('club-1', 't1', 'u2')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });
});

describe('TournamentService — terrains bloqués', () => {
  beforeEach(() => { releaseCourtBlocksMock.mockReset().mockResolvedValue({ released: 0 }); });

  it('annuler un tournoi libere ses terrains', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', status: 'PUBLISHED', entryFee: null, requirePrepayment: false, refereeUserId: null,
    } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'CANCELLED' } as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);

    await new TournamentService().updateTournament('t1', 'club-demo', { status: 'CANCELLED' } as any);

    expect(releaseCourtBlocksMock).toHaveBeenCalledWith('club-demo', { kind: 'tournament', id: 't1' });
  });

  it('ne libere rien quand le tournoi etait DEJA annule', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', status: 'CANCELLED', entryFee: null, requirePrepayment: false, refereeUserId: null,
    } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1', status: 'CANCELLED' } as any);

    await new TournamentService().updateTournament('t1', 'club-demo', { status: 'CANCELLED' } as any);

    expect(releaseCourtBlocksMock).not.toHaveBeenCalled();
  });

  it('ne libere rien sur une modification ordinaire', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({
      id: 't1', status: 'PUBLISHED', entryFee: null, requirePrepayment: false, refereeUserId: null,
    } as any);
    prismaMock.tournament.update.mockResolvedValue({ id: 't1' } as any);

    await new TournamentService().updateTournament('t1', 'club-demo', { maxTeams: 16 } as any);

    expect(releaseCourtBlocksMock).not.toHaveBeenCalled();
  });

  it('supprimer un tournoi libere ses terrains AVANT le delete', async () => {
    const order: string[] = [];
    releaseCourtBlocksMock.mockImplementation(async () => { order.push('release'); return { released: 2 }; });
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1' } as any);
    prismaMock.tournamentRegistration.count.mockResolvedValue(0 as any);
    prismaMock.tournament.delete.mockImplementation((async () => { order.push('delete'); return { id: 't1' }; }) as any);

    await new TournamentService().deleteTournament('t1', 'club-demo');

    expect(order).toEqual(['release', 'delete']);
  });

  it('ne libere rien si la suppression est refusee (des inscrits)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue({ id: 't1' } as any);
    prismaMock.tournamentRegistration.count.mockResolvedValue(3 as any);

    await expect(new TournamentService().deleteTournament('t1', 'club-demo')).rejects.toThrow('HAS_REGISTRATIONS');
    expect(releaseCourtBlocksMock).not.toHaveBeenCalled();
  });
});
