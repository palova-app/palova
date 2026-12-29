import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

jest.mock('../../email/notifications', () => ({
  notifyReservationReminder: jest.fn(),
  notifyMatchResultPrompt: jest.fn(),
  notifyTournamentDeadlineReminder: jest.fn(),
  notifyEventDeadlineReminder: jest.fn(),
  notifyTournamentUpcomingReminder: jest.fn(),
  notifyParticipationRequest: jest.fn(),
  notifyEventUpcomingReminder: jest.fn(),
  notifySubscriptionRenewalNotice: jest.fn(),
}));

import {
  notifyReservationReminder,
  notifyMatchResultPrompt,
  notifyTournamentDeadlineReminder,
  notifyEventDeadlineReminder,
  notifyTournamentUpcomingReminder,
  notifyEventUpcomingReminder,
  notifySubscriptionRenewalNotice,
} from '../../email/notifications';
import { groupChatService } from '../../services/chat/groupChat.service';
jest.mock('../../services/chat/groupChat.service', () => ({ groupChatService: { createIfMissing: jest.fn() } }));
import { runReminders, REMINDER_WINDOWS, REMINDER_PERIOD_MIN, DEADLINE_REMINDER_LEAD_MIN, GROUP_CHAT_CATCHUP_DAYS } from '../reminders.job';
import { RENEWAL_NOTICE_LEAD_DAYS } from '../../services/subscription/subscriptionPeriod';

const notifyMock = notifyReservationReminder as jest.Mock;
const fixedNow = new Date('2026-07-01T12:00:00Z');

// Les deux passes d'abonnement tournent à CHAQUE run : sans ce défaut, toutes les suites
// ci-dessous itéreraient sur un `undefined` renvoyé par le mock Prisma.
beforeEach(() => {
  prismaMock.subscription.findMany.mockResolvedValue([] as any);
  prismaMock.subscription.update.mockResolvedValue({} as any);
  (notifySubscriptionRenewalNotice as jest.Mock).mockReset();
});

it.each([['J-6', 6], ['J-3', 3]])('demande aux paires si elles viennent à %s', async (key, days) => {
  const { notifyParticipationRequest } = jest.requireMock('../../email/notifications');
  notifyParticipationRequest.mockClear();
  const start = new Date(fixedNow.getTime() + days * 86_400_000 - 60_000);
  for (const m of [prismaMock.reservation, prismaMock.clubEvent] as any[]) m.findMany.mockResolvedValue([]);
  (prismaMock.tournament.findMany as jest.Mock).mockImplementation(async ({ where }: any) =>
    (where.startTime && where.startTime.gt < start && start <= where.startTime.lte ? [{ id: 't1' }] : []));
  await runReminders(fixedNow);
  expect(notifyParticipationRequest.mock.calls).toEqual([['t1', key]]);
});

describe('runReminders', () => {
  beforeEach(() => {
    notifyMock.mockReset();
    prismaMock.reservation.findMany.mockResolvedValue([{ id: 'r1' }] as any);
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
  });

  it('calls notifyReservationReminder for J-1 and H-2 windows', async () => {
    await runReminders(fixedNow);
    expect(notifyMock).toHaveBeenCalledWith('r1', 'J-1');
    expect(notifyMock).toHaveBeenCalledWith('r1', 'H-2');
  });

  it('queries correct startTime bounds for each window', async () => {
    await runReminders(fixedNow);

    for (const w of REMINDER_WINDOWS) {
      const expectedFrom = new Date(fixedNow.getTime() + (w.leadMin - REMINDER_PERIOD_MIN) * 60000);
      const expectedTo = new Date(fixedNow.getTime() + w.leadMin * 60000);

      expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'CONFIRMED',
            startTime: { gt: expectedFrom, lte: expectedTo },
          }),
        }),
      );
    }
  });

  it('catches errors per reservation and continues', async () => {
    notifyMock.mockRejectedValueOnce(new Error('network error'));
    await expect(runReminders(fixedNow)).resolves.not.toThrow();
    // Still calls for both windows (2 calls total)
    expect(notifyMock).toHaveBeenCalledTimes(2);
  });
});

describe('runReminders — passe post-match', () => {
  const promptMock = notifyMatchResultPrompt as jest.Mock;
  const fixedNow2 = new Date('2026-07-01T12:00:00Z');

  beforeEach(() => {
    promptMock.mockReset();
    (notifyReservationReminder as jest.Mock).mockReset();
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
    // 1er appel findMany = fenêtre J-1, 2e = H-2, 3e = passe post-match.
    prismaMock.reservation.findMany.mockResolvedValue([{ id: 'rp1' }] as any);
  });

  it('notifie le résultat pour les réservations finies dans la tranche [-30min, -15min]', async () => {
    await runReminders(fixedNow2);
    expect(promptMock).toHaveBeenCalledWith('rp1');
    // La requête post-match cible endTime dans la bonne tranche.
    const postCall = (prismaMock.reservation.findMany as jest.Mock).mock.calls.find(
      (c) => c[0]?.where?.endTime,
    );
    expect(postCall).toBeTruthy();
    const expectedFrom = new Date(fixedNow2.getTime() - 30 * 60000);
    const expectedTo = new Date(fixedNow2.getTime() - 15 * 60000);
    expect(postCall[0].where.endTime).toEqual({ gt: expectedFrom, lte: expectedTo });
    expect(postCall[0].where.status).toBe('CONFIRMED');
  });

  it('un échec de notification post-match ne casse pas le job', async () => {
    promptMock.mockRejectedValueOnce(new Error('boom'));
    await expect(runReminders(fixedNow2)).resolves.not.toThrow();
  });
});

describe('runReminders — rappel clôture tournoi/event (J-1)', () => {
  const deadlineMock = notifyTournamentDeadlineReminder as jest.Mock;
  const eventDeadlineMock = notifyEventDeadlineReminder as jest.Mock;
  const fixedNow3 = new Date('2026-07-01T12:00:00Z');

  beforeEach(() => {
    deadlineMock.mockReset();
    eventDeadlineMock.mockReset();
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
  });

  it('notifie les tournois et events dont la clôture tombe dans la tranche J-1', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([{ id: 't1' }] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([{ id: 'e1' }] as any);

    await runReminders(fixedNow3);

    expect(deadlineMock).toHaveBeenCalledWith('t1');
    expect(eventDeadlineMock).toHaveBeenCalledWith('e1');

    const expectedFrom = new Date(fixedNow3.getTime() + (DEADLINE_REMINDER_LEAD_MIN - REMINDER_PERIOD_MIN) * 60000);
    const expectedTo = new Date(fixedNow3.getTime() + DEADLINE_REMINDER_LEAD_MIN * 60000);
    expect(prismaMock.tournament.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', registrationDeadline: { gt: expectedFrom, lte: expectedTo } },
      }),
    );
    expect(prismaMock.clubEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', registrationDeadline: { gt: expectedFrom, lte: expectedTo } },
      }),
    );
  });

  it('un échec sur un tournoi ne bloque pas les autres', async () => {
    prismaMock.tournament.findMany.mockResolvedValue([{ id: 't1' }, { id: 't2' }] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
    deadlineMock.mockRejectedValueOnce(new Error('smtp down'));

    await expect(runReminders(fixedNow3)).resolves.not.toThrow();
    expect(deadlineMock).toHaveBeenCalledTimes(2);
  });
});

describe('runReminders — rappel jour J tournoi/event (J-1, H-2)', () => {
  const upcomingMock = notifyTournamentUpcomingReminder as jest.Mock;
  const eventUpcomingMock = notifyEventUpcomingReminder as jest.Mock;
  const fixedNow4 = new Date('2026-07-01T12:00:00Z');

  beforeEach(() => {
    upcomingMock.mockReset();
    eventUpcomingMock.mockReset();
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    prismaMock.tournament.findMany.mockResolvedValue([{ id: 't1' }] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([{ id: 'e1' }] as any);
  });

  it('notifie pour les fenêtres J-1 ET H-2', async () => {
    await runReminders(fixedNow4);

    expect(upcomingMock).toHaveBeenCalledWith('t1', 'J-1');
    expect(upcomingMock).toHaveBeenCalledWith('t1', 'H-2');
    expect(eventUpcomingMock).toHaveBeenCalledWith('e1', 'J-1');
    expect(eventUpcomingMock).toHaveBeenCalledWith('e1', 'H-2');
  });

  it('interroge startTime avec les mêmes bornes que REMINDER_WINDOWS', async () => {
    await runReminders(fixedNow4);

    for (const w of REMINDER_WINDOWS) {
      const expectedFrom = new Date(fixedNow4.getTime() + (w.leadMin - REMINDER_PERIOD_MIN) * 60000);
      const expectedTo = new Date(fixedNow4.getTime() + w.leadMin * 60000);
      expect(prismaMock.tournament.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'PUBLISHED', startTime: { gt: expectedFrom, lte: expectedTo } },
        }),
      );
    }
  });

  it('un échec sur un event ne bloque pas les autres appels', async () => {
    eventUpcomingMock.mockRejectedValueOnce(new Error('boom'));
    await expect(runReminders(fixedNow4)).resolves.not.toThrow();
    expect(eventUpcomingMock).toHaveBeenCalledTimes(2); // J-1 et H-2 malgré l'échec du premier
  });
});

describe('runReminders — création du groupe de chat à la clôture', () => {
  const fixedNow4 = new Date('2026-07-01T12:00:00Z');

  beforeEach(() => {
    (groupChatService.createIfMissing as jest.Mock).mockReset();
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
  });

  /** La passe « groupe de chat » est la seule à filtrer sur l'absence de groupe. */
  const isGroupChatPass = (where: { groupChat?: unknown }) => where.groupChat === null;

  it('appelle createIfMissing pour chaque tournoi/event dont la deadline vient de passer (tranche lead=0)', async () => {
    (prismaMock.tournament.findMany as jest.Mock).mockImplementation(({ where }: { where: { groupChat?: unknown } }) =>
      Promise.resolve(isGroupChatPass(where) ? [{ id: 't1' }] : []));
    (prismaMock.clubEvent.findMany as jest.Mock).mockImplementation(({ where }: { where: { groupChat?: unknown } }) =>
      Promise.resolve(isGroupChatPass(where) ? [{ id: 'e1' }] : []));

    await runReminders(fixedNow4);

    expect(groupChatService.createIfMissing).toHaveBeenCalledWith('tournament', 't1');
    expect(groupChatService.createIfMissing).toHaveBeenCalledWith('event', 'e1');
  });

  // ⚠️ Régression du 2026-08-06 : le backend éteint ou redémarré pendant la tranche de 15 min
  // suivant la clôture ⇒ groupe JAMAIS créé, et rien ne le rattrape (ni une passe ultérieure,
  // ni l'interrupteur admin, qui n'active que `groupChatEnabled`). Constaté en recette : 3
  // groupes seulement sur les 21 tournois de club-demo. La passe doit donc balayer les
  // clôtures déjà passées, pas la seule tranche courante.
  it('rattrape une clôture passée depuis plusieurs jours dont le groupe manque encore', async () => {
    let seen: { gt: Date; lte: Date } | undefined;
    (prismaMock.tournament.findMany as jest.Mock).mockImplementation(({ where }: { where: { groupChat?: unknown; registrationDeadline?: { gt: Date; lte: Date } } }) => {
      if (!isGroupChatPass(where)) return Promise.resolve([]);
      seen = where.registrationDeadline;
      return Promise.resolve([{ id: 't-oublie' }]);
    });
    (prismaMock.clubEvent.findMany as jest.Mock).mockResolvedValue([] as any);

    await runReminders(fixedNow4);

    expect(groupChatService.createIfMissing).toHaveBeenCalledWith('tournament', 't-oublie');
    // La fenêtre remonte bien au-delà de la tranche des rappels…
    const spanMin = (seen!.lte.getTime() - seen!.gt.getTime()) / 60000;
    expect(spanMin).toBeGreaterThan(REMINDER_PERIOD_MIN);
    expect(seen!.gt).toEqual(new Date(fixedNow4.getTime() - GROUP_CHAT_CATCHUP_DAYS * 86_400_000));
    expect(seen!.lte).toEqual(fixedNow4);
  });

  it('ne balaie pas tout l’historique : la fenêtre de rattrapage est bornée', async () => {
    (prismaMock.tournament.findMany as jest.Mock).mockResolvedValue([] as any);
    (prismaMock.clubEvent.findMany as jest.Mock).mockResolvedValue([] as any);
    await runReminders(fixedNow4);
    const passes = (prismaMock.tournament.findMany as jest.Mock).mock.calls
      .map(([args]: [{ where: { groupChat?: unknown; registrationDeadline?: { gt: Date } } }]) => args.where)
      .filter((w) => w.groupChat === null);
    expect(passes).toHaveLength(1);
    expect(passes[0].registrationDeadline!.gt.getTime()).toBeGreaterThan(0);
  });

  it('un échec de createIfMissing ne casse pas le job (best-effort, reportError)', async () => {
    (prismaMock.tournament.findMany as jest.Mock).mockImplementation(({ where }: { where: { registrationDeadline?: unknown } }) =>
      Promise.resolve(where.registrationDeadline ? [{ id: 't1' }] : []));
    (prismaMock.clubEvent.findMany as jest.Mock).mockResolvedValue([] as any);
    (groupChatService.createIfMissing as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    await expect(runReminders(fixedNow4)).resolves.not.toThrow();
  });
});

// --- Avis de reconduction (loi Chatel, art. L215-1) : passe d'envoi + passe de sortie libre.

const NOW = new Date('2026-07-01T12:00:00Z');
const LEAD_MS = RENEWAL_NOTICE_LEAD_DAYS * 86_400_000;
/** Échéance tombant dans la tranche J-60 du run : [now + lead − 15 min, now + lead]. */
const IN_SLICE = new Date(NOW.getTime() + LEAD_MS - 5 * 60000);

/** Aiguille les deux passes : seule celle de sortie libre filtre sur `freeExitSince: null`. */
function mockSubscriptionPasses(opts: { due?: unknown[]; passed?: unknown[] }) {
  (prismaMock.subscription.findMany as jest.Mock).mockImplementation((args: any) =>
    Promise.resolve(args?.where?.freeExitSince === null ? (opts.passed ?? []) : (opts.due ?? [])));
}

describe('runReminders — avis de reconduction', () => {
  const noticeMock = notifySubscriptionRenewalNotice as jest.Mock;

  beforeEach(() => {
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
  });

  it('envoie l’avis pour une échéance à J-60 non encore couverte', async () => {
    mockSubscriptionPasses({ due: [{ id: 's1', renewalDeadlineAt: IN_SLICE, renewalNoticeSentFor: null, cancelAt: null }] });
    await runReminders(NOW);
    expect(noticeMock).toHaveBeenCalledWith('s1');
  });

  it('interroge la colonne indexée renewalDeadlineAt sur la tranche J-60, sans OR', async () => {
    mockSubscriptionPasses({});
    await runReminders(NOW);

    const call = (prismaMock.subscription.findMany as jest.Mock).mock.calls
      .find((c) => c[0]?.where?.renewalDeadlineAt?.gt);
    expect(call).toBeTruthy();
    expect(call[0].where.renewalDeadlineAt).toEqual({
      gt: new Date(NOW.getTime() + LEAD_MS - REMINDER_PERIOD_MIN * 60000),
      lte: new Date(NOW.getTime() + LEAD_MS),
    });
    // La comparaison avec l'avis déjà envoyé se fait EN MÉMOIRE : un OR Prisma ferait
    // perdre l'index sur renewal_deadline_at.
    expect(call[0].where.OR).toBeUndefined();
    expect(call[0].where.renewalNoticeSentFor).toBeUndefined();
  });

  it('ne renvoie pas un avis déjà couvert pour cette échéance', async () => {
    mockSubscriptionPasses({ due: [{ id: 's1', renewalDeadlineAt: IN_SLICE, renewalNoticeSentFor: IN_SLICE, cancelAt: null }] });
    await runReminders(NOW);
    expect(noticeMock).not.toHaveBeenCalled();
  });

  it('renvoie un avis quand l’échéance a bougé depuis le dernier envoi', async () => {
    mockSubscriptionPasses({ due: [{
      id: 's1', renewalDeadlineAt: IN_SLICE,
      renewalNoticeSentFor: new Date('2025-09-01T00:00:00Z'), cancelAt: null,
    }] });
    await runReminders(NOW);
    expect(noticeMock).toHaveBeenCalledWith('s1');
  });

  it('n’avise pas un abonnement déjà arrêté avant l’échéance (il n’y a rien à reconduire)', async () => {
    mockSubscriptionPasses({ due: [{
      id: 's1', renewalDeadlineAt: IN_SLICE, renewalNoticeSentFor: null,
      cancelAt: new Date(IN_SLICE.getTime() - 86_400_000),
    }] });
    await runReminders(NOW);
    expect(noticeMock).not.toHaveBeenCalled();
  });

  it('un échec d’envoi ne bloque pas les autres avis', async () => {
    mockSubscriptionPasses({ due: [
      { id: 's1', renewalDeadlineAt: IN_SLICE, renewalNoticeSentFor: null, cancelAt: null },
      { id: 's2', renewalDeadlineAt: IN_SLICE, renewalNoticeSentFor: null, cancelAt: null },
    ] });
    noticeMock.mockRejectedValueOnce(new Error('smtp down'));
    await expect(runReminders(NOW)).resolves.not.toThrow();
    expect(noticeMock).toHaveBeenCalledTimes(2);
  });
});

describe('runReminders — sortie libre faute d’avis', () => {
  beforeEach(() => {
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    prismaMock.tournament.findMany.mockResolvedValue([] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
  });

  it('pose la sortie libre sur une échéance franchie sans avis', async () => {
    const deadline = new Date('2026-06-01T00:00:00Z');
    mockSubscriptionPasses({ passed: [{ id: 's2', renewalDeadlineAt: deadline, renewalNoticeSentFor: null }] });

    await runReminders(NOW);

    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's2' },
      data: { freeExitSince: deadline },
    }));
  });

  it('ne pose pas la sortie libre si l’avis couvrait bien l’échéance', async () => {
    const deadline = new Date('2026-06-01T00:00:00Z');
    mockSubscriptionPasses({ passed: [{ id: 's2', renewalDeadlineAt: deadline, renewalNoticeSentFor: deadline }] });

    await runReminders(NOW);

    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('ne repasse pas sur un abonnement déjà en sortie libre (filtre SQL freeExitSince: null)', async () => {
    mockSubscriptionPasses({});
    await runReminders(NOW);

    const call = (prismaMock.subscription.findMany as jest.Mock).mock.calls
      .find((c) => c[0]?.where?.freeExitSince === null);
    expect(call).toBeTruthy();
    expect(call[0].where.renewalDeadlineAt).toEqual({ lte: NOW });
    // Un abonnement dont la couverture est déjà éteinte n'a plus rien à résilier : le
    // borner ici garde la tranche petite au lieu de rescanner tout le passé à chaque run.
    expect(call[0].where.expiresAt).toEqual({ gt: NOW });
  });

  it('un échec d’écriture ne casse pas le job', async () => {
    const deadline = new Date('2026-06-01T00:00:00Z');
    mockSubscriptionPasses({ passed: [
      { id: 's2', renewalDeadlineAt: deadline, renewalNoticeSentFor: null },
      { id: 's3', renewalDeadlineAt: deadline, renewalNoticeSentFor: null },
    ] });
    (prismaMock.subscription.update as jest.Mock).mockRejectedValueOnce(new Error('db down'));

    await expect(runReminders(NOW)).resolves.not.toThrow();
    expect(prismaMock.subscription.update).toHaveBeenCalledTimes(2);
  });
});
