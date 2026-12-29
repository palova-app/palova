import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

// Le DISPATCHER reste RÉEL dans cette suite (contrairement aux autres suites de
// notifications, qui le remplacent par un espion) : le garde-fou anti-preferPush ne prouve
// rien s'il n'observe pas le vrai aiguillage de canaux. Seuls le SMTP, le push et le SSE
// sont neutralisés.
jest.mock('../mailer', () => ({ sendMail: jest.fn().mockResolvedValue(undefined), emailDevMode: false }));
jest.mock('../../services/infra/sse.service', () => ({
  SSEService: { getInstance: () => ({ notifyUser: jest.fn() }) },
}));
jest.mock('../../services/notification/push', () => ({
  deliverPush: jest.fn().mockResolvedValue(undefined),
  resolvePushIcon: jest.fn().mockResolvedValue(null),
  resolvePushBadge: jest.fn().mockResolvedValue(null),
}));

import { notifySubscriptionRenewalNotice } from '../notifications';
import { sendMail } from '../mailer';
import { deliverPush } from '../../services/notification/push';

const club = {
  id: 'club-1', name: 'Padel Arena Paris', slug: 'arena', logoUrl: null, logoWideUrl: null,
  accentColor: '#d6ff3f', timezone: 'Europe/Paris',
  address: null, city: null, contactPhone: null, contactEmail: null,
};

const SUB = {
  id: 's1', clubId: 'club-1', userId: 'u1',
  // 1er septembre 2026 00h00 Paris — hors changement d'heure, pas de piège DST.
  renewalDeadlineAt: new Date('2026-08-31T22:00:00Z'),
  periodPriceSnapshot: '30',
  user: { id: 'u1', email: 'marie@example.com', firstName: 'Marie' },
  plan: { name: 'Padel illimité' },
  club,
};

const sendMailMock = sendMail as jest.Mock;

describe('notifySubscriptionRenewalNotice', () => {
  beforeEach(() => {
    sendMailMock.mockClear();
    (deliverPush as jest.Mock).mockClear();
    prismaMock.subscription.findUnique.mockResolvedValue(SUB as any);
    prismaMock.subscription.update.mockResolvedValue({} as any);
    prismaMock.clubEmailTemplate.findUnique.mockResolvedValue(null as any);
    prismaMock.notificationPreference.findMany.mockResolvedValue([] as any);
    prismaMock.notification.create.mockResolvedValue({ id: 'n1' } as any);
    prismaMock.pushSubscription.findMany.mockResolvedValue([] as any);
  });

  it('envoie l’email et trace l’échéance couverte', async () => {
    await notifySubscriptionRenewalNotice('s1');

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock.mock.calls[0][0].to).toBe('marie@example.com');
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's1' },
      data: expect.objectContaining({ renewalNoticeSentFor: SUB.renewalDeadlineAt }),
    }));
  });

  it('porte la date limite de refus, le montant et le lien d’arrêt', async () => {
    await notifySubscriptionRenewalNotice('s1');

    const mail = sendMailMock.mock.calls[0][0];
    expect(mail.subject).toContain('Padel illimité');
    // Reconduction le 1er septembre → refus possible jusqu'au 31 août (veille).
    expect(mail.html).toContain('mardi 1 septembre 2026');
    expect(mail.html).toContain('lundi 31 août 2026');
    expect(mail.html).toContain('30,00 €');
    // ⚠️ Le lien par lequel l'abonné refuse la reconduction doit exister : `/me/abonnements`
    // n'a jamais été une page, l'avis légal renvoyait sur un 404.
    expect(mail.html).toContain('/me/profile?tab=portefeuille');
    expect(mail.html).not.toContain('/me/abonnements');
  });

  // ⚠️ GARDE-FOU DE CONFORMITÉ — ne pas assouplir.
  // L'avis de reconduction (art. L215-1) est une preuve ÉCRITE : le mécanisme de rappels
  // push-prioritaires (`preferPush` dans le dispatcher) supprimerait l'email dès que le
  // destinataire a un push actif. Ce test doit virer au ROUGE si quelqu'un ajoute ce drapeau
  // — ou fait passer l'email par un canal que les préférences peuvent éteindre.
  it('envoie l’email MÊME quand le destinataire a un push actif', async () => {
    prismaMock.pushSubscription.findMany.mockResolvedValue(
      [{ endpoint: 'https://push/1', p256dh: 'k', auth: 'a' }] as any);

    await notifySubscriptionRenewalNotice('s1');

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(deliverPush).toHaveBeenCalledTimes(1); // le push reste un COMPLÉMENT, pas un substitut
  });

  // Même raisonnement : l'avis ne dépend d'aucun réglage de notification. Un abonné qui a
  // coupé les emails « Paiements » doit quand même recevoir l'avis, sans quoi Palova
  // opposerait un engagement qu'elle n'a jamais notifié.
  it('envoie l’email même si l’abonné a coupé le canal email de la catégorie', async () => {
    prismaMock.notificationPreference.findMany.mockResolvedValue(
      [{ category: 'PAYMENTS', channel: 'EMAIL', enabled: false }] as any);

    await notifySubscriptionRenewalNotice('s1');

    expect(sendMailMock).toHaveBeenCalledTimes(1);
  });

  it('n’écrit aucune preuve si l’envoi échoue (l’échéance restera sans avis)', async () => {
    sendMailMock.mockRejectedValueOnce(new Error('smtp down'));

    await expect(notifySubscriptionRenewalNotice('s1')).rejects.toThrow('smtp down');
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('ne fait rien sans échéance de reconduction ni email', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, renewalDeadlineAt: null } as any);
    await notifySubscriptionRenewalNotice('s1');
    expect(sendMailMock).not.toHaveBeenCalled();

    prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, user: { ...SUB.user, email: null } } as any);
    await notifySubscriptionRenewalNotice('s1');
    expect(sendMailMock).not.toHaveBeenCalled();

    prismaMock.subscription.findUnique.mockResolvedValue(null as any);
    await notifySubscriptionRenewalNotice('s1');
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });
});
