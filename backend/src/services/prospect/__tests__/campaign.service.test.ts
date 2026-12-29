import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  CampaignService, MAX_BOUNCES_PER_DAY, MAX_BOUNCES_TOTAL, FOLLOW_UP_AFTER_DAYS, MANUAL_SEND_MAX,
  campaignSwitches,
} from '../campaign.service';

jest.mock('../campaignMailer', () => ({
  campaignMailerReady: jest.fn(() => true),
  sendCampaignMail: jest.fn(async () => undefined),
}));
import { sendCampaignMail, campaignMailerReady } from '../campaignMailer';

const service = new CampaignService();
const campaign = (over: Record<string, unknown> = {}) => ({
  id: 'campaign', running: true, dailyQuota: 20, bounceTotal: 0,
  startedAt: new Date(), suspendedAt: null, suspendedReason: null, ...over,
});

// ⚠️ `deliver` RÉSERVE le prospect avant d'envoyer (`updateMany` conditionnel) : sans ce défaut,
// chaque test devrait le remocker, et un oubli ferait passer le test pour « rien n'est parti ».
// Les tests de course l'écrasent volontairement avec `{ count: 0 }`.
// ⚠️ Les relances sont COUPÉES en production (`campaignSwitches.followUpsPaused`, 2026-12-05).
// Les tests de la relance ci-dessous la rallument pour garder son fonctionnement prêt ; le bloc
// « relances coupées » vérifie, lui, que rien ne part tant que l'interrupteur est posé.
const PAUSED_IN_PROD = campaignSwitches.followUpsPaused;
beforeEach(() => {
  prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
  campaignSwitches.followUpsPaused = false;
});
afterAll(() => { campaignSwitches.followUpsPaused = PAUSED_IN_PROD; });

describe('relances coupées (décision du 2026-12-05)', () => {
  beforeEach(() => { jest.clearAllMocks(); campaignSwitches.followUpsPaused = true; });

  it('l’interrupteur est posé dans le code livré', () => {
    expect(PAUSED_IN_PROD).toBe(true);
  });

  it('la file : plus de TO_SEND → DONE, sans chercher qui relancer', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    expect(await service.sendNext()).toBe('DONE');
    expect(prismaMock.prospectClub.findFirst).toHaveBeenCalledTimes(1);
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('le bouton ciblé refuse la relance, avec un code à lui', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue({
      id: 'p9', name: 'Padel Exemple', email: 'contact@exemple.fr', code: 'AB12CD', demoClubId: null,
      status: 'SENT', followUpAt: null, sentAt: new Date(Date.now() - 30 * 24 * 3600 * 1000),
    } as never);

    await expect(service.sendTo('p9', 'FOLLOW_UP')).rejects.toThrow('FOLLOW_UP_PAUSED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('les premiers envois continuent', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'Neuf', email: 'a@b.fr', code: 'K7M2QX' } as never);

    expect(await service.sendNext()).toBe('SENT');
  });
});

describe('CampaignService.sendNext', () => {
  beforeEach(() => jest.clearAllMocks());

  it('campagne à l’arrêt → aucun envoi', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ running: false }) as never);
    expect(await service.sendNext()).toBe('NOT_RUNNING');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('quota du jour atteint → aucun envoi', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(20 as never);
    expect(await service.sendNext()).toBe('QUOTA_REACHED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('plus rien à envoyer → DONE', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);
    expect(await service.sendNext()).toBe('DONE');
  });

  it('envoie UN prospect et le passe en SENT', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect(await service.sendNext()).toBe('SENT');
    expect(sendCampaignMail).toHaveBeenCalledTimes(1);
    const mail = (sendCampaignMail as jest.Mock).mock.calls[0][0];
    expect(mail.to).toBe('contact@pa.fr');
    expect(mail.headers['List-Unsubscribe']).toContain('/api/invite/stop');
    expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    // ⚠️ La réservation porte la CONDITION d'éligibilité dans son `where` : c'est Postgres qui
    // arbitre entre deux envois simultanés, pas une lecture-puis-écriture côté Node.
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', status: 'TO_SEND' },
      data: expect.objectContaining({ status: 'SENT' }),
    });
  });

  // ⚠️ L'ORDRE est l'invariant : réserver, PUIS envoyer. Envoyer d'abord laisse une lettre
  // partie et un club encore « À envoyer » si l'écriture se perd — donc une 2ᵉ lettre au clic
  // suivant, sous le nom d'Emil, irrattrapable.
  it('réserve le prospect AVANT d’envoyer, jamais l’inverse', async () => {
    const ordre: string[] = [];
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.updateMany.mockImplementation(
      (() => { ordre.push('reservation'); return Promise.resolve({ count: 1 }); }) as never,
    );
    (sendCampaignMail as jest.Mock).mockImplementation(async () => { ordre.push('envoi'); });

    await service.sendNext();
    expect(ordre).toEqual(['reservation', 'envoi']);
  });

  it('reservation perdue (un autre envoi a pris ce club) → rien ne part', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 0 } as never);

    expect(await service.sendNext()).toBe('ALREADY_SENT');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('ne choisit QUE des TO_SEND — jamais un exclu ni un désinscrit', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);
    await service.sendNext();
    expect(prismaMock.prospectClub.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'TO_SEND' },
    }));
  });

  it('un envoi qui échoue marque BOUNCED et n’avale pas l’erreur en silence', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValueOnce(3 as never).mockResolvedValueOnce(1 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'X', email: 'mort@nulle-part.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);
    prismaMock.prospectCampaign.update.mockResolvedValue({} as never);
    (sendCampaignMail as jest.Mock).mockRejectedValueOnce(new Error('550 mailbox unavailable'));

    expect(await service.sendNext()).toBe('BOUNCED');
    expect(prismaMock.prospectClub.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p1' }, data: expect.objectContaining({ status: 'BOUNCED' }),
    }));
  });
});

// Incident du 2026-12-07 : deux adresses de test `…@prospect.palova.invalid` restées en file ont
// été refusées par le serveur, et chaque refus a SUSPENDU toute la campagne.
describe('adresse impossible (domaine réservé) — jamais tentée, jamais comptée comme rejet', () => {
  beforeEach(() => jest.clearAllMocks());
  const TEST_CLUB = { id: 'p1', name: 'Test', email: 'verification-us-pecq-20261017@prospect.palova.invalid', code: 'K7M2QX', demoClubId: null };

  it('la file l’écarte en EXCLUDED sans rien envoyer ni toucher au compteur de rejets', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ bounceTotal: 85 }) as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(TEST_CLUB as never);

    expect(await service.sendNext()).toBe('EXCLUDED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.prospectClub.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', status: { in: ['TO_SEND', 'SENT'] } }, data: { status: 'EXCLUDED' },
    });
    expect(prismaMock.prospectCampaign.update).not.toHaveBeenCalled();
  });

  it('un lot passe au club suivant au lieu de s’arrêter', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(TEST_CLUB as never)
      .mockResolvedValueOnce({ id: 'p2', name: 'Vrai club', email: 'contact@vrai-club.fr', code: 'AB12CD', demoClubId: null } as never);

    const res = await service.sendMany(2);
    expect(res.sent).toBe(1);
    expect(res.bounced).toBe(0);
    expect(sendCampaignMail).toHaveBeenCalledTimes(1);
    expect((sendCampaignMail as jest.Mock).mock.calls[0][0].to).toBe('contact@vrai-club.fr');
  });
});

describe('CampaignService — relance', () => {
  beforeEach(() => jest.clearAllMocks());

  const relançable = {
    id: 'p9', name: 'Padel Exemple', email: 'contact@exemple.fr', code: 'AB12CD', demoClubId: null,
  };

  // ⚠️ La relance ne se déclenche QUE quand il n'y a plus rien à envoyer : une liste fraîche
  // passe toujours avant un rappel, sinon un import neuf attendrait derrière les relances.
  it('ne relance personne tant qu’il reste un TO_SEND', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(
      { id: 'p1', name: 'Neuf', email: 'a@b.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect(await service.sendNext()).toBe('SENT');
    expect(prismaMock.prospectClub.findFirst).toHaveBeenCalledTimes(1);
  });

  it('plus de TO_SEND : relance un envoi assez ancien et pose followUpAt', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(relançable as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect(await service.sendNext()).toBe('FOLLOWED_UP');
    const mail = (sendCampaignMail as jest.Mock).mock.calls[0][0];
    expect(mail.to).toBe('contact@exemple.fr');
    expect(mail.subject).toContain('Padel Exemple');
    // ⚠️ La relance porte les mêmes en-têtes de désinscription : c'est de la prospection.
    expect(mail.headers['List-Unsubscribe']).toContain('/api/invite/stop');

    const arg = prismaMock.prospectClub.updateMany.mock.calls[0][0] as {
      where: Record<string, unknown>; data: Record<string, unknown>;
    };
    expect(arg.data.followUpAt).toBeInstanceOf(Date);
    // ⚠️ Le statut ne bouge PAS : il dit d'où vient le prospect, pas combien de fois on l'a écrit.
    expect(arg.data.status).toBeUndefined();
    // ⚠️ `followUpAt: null` DANS la condition : c'est lui, et pas une lecture préalable, qui
    // interdit une 2ᵉ relance quand deux envois partent en même temps.
    expect(arg.where).toEqual({ id: 'p9', status: 'SENT', followUpAt: null });
  });

  it('ne relance qu’un SENT jamais relancé, et pas avant le délai', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(null as never);

    await service.sendNext();
    const where = (prismaMock.prospectClub.findFirst.mock.calls[1][0] as {
      where: { status: string; followUpAt: null; sentAt: { lte: Date } };
    }).where;
    expect(where.status).toBe('SENT');
    expect(where.followUpAt).toBeNull();
    const seuil = Date.now() - FOLLOW_UP_AFTER_DAYS * 24 * 3600 * 1000;
    expect(Math.abs(where.sentAt.lte.getTime() - seuil)).toBeLessThan(5000);
  });

  it('plus rien à relancer non plus → DONE', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);
    expect(await service.sendNext()).toBe('DONE');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('une relance rejetée marque BOUNCED comme un premier envoi', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValueOnce(0 as never).mockResolvedValueOnce(1 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(relançable as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);
    prismaMock.prospectCampaign.update.mockResolvedValue({} as never);
    (sendCampaignMail as jest.Mock).mockRejectedValueOnce(new Error('550 mailbox unavailable'));

    expect(await service.sendNext()).toBe('BOUNCED');
    expect(prismaMock.prospectClub.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p9' }, data: expect.objectContaining({ status: 'BOUNCED' }),
    }));
  });

  // ⚠️ Le plafond quotidien protège la RÉPUTATION du domaine : une relance pèse autant qu'un
  // premier envoi, elle doit donc entrer dans le même compte.
  it('les relances du jour entrent dans le quota quotidien', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    await service.sendNext();
    const where = prismaMock.prospectClub.count.mock.calls[0][0] as { where: { OR?: unknown[] } };
    expect(where.where.OR).toHaveLength(2);
  });
});

describe('CampaignService.sendMany — le seul chemin d’envoi, déclenché À LA MAIN', () => {
  beforeEach(() => jest.clearAllMocks());

  const prospect = (id: string) => ({
    id, name: `Club ${id}`, email: `contact@${id}.fr`, code: 'AB12CD', demoClubId: null,
  });

  it('envoie exactement le nombre demandé', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect('p1') as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    const res = await service.sendMany(3);

    expect(sendCampaignMail).toHaveBeenCalledTimes(3);
    expect(res.sent).toBe(3);
    expect(res.stoppedBy).toBe('COUNT');
  });

  // ⚠️ Le plafond quotidien reste le garde-fou de la réputation du domaine : le déclencher à
  // la main ne doit pas permettre de le franchir.
  it('s’arrête net sur le quota du jour', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ dailyQuota: 2 }) as never);
    prismaMock.prospectClub.count.mockResolvedValueOnce(0 as never).mockResolvedValueOnce(1 as never)
      .mockResolvedValue(2 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect('p1') as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    const res = await service.sendMany(10);

    expect(res.sent).toBe(2);
    expect(res.stoppedBy).toBe('QUOTA_REACHED');
  });

  it('s’arrête quand il n’y a plus personne à écrire', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    const res = await service.sendMany(5);

    expect(res.sent).toBe(0);
    expect(res.stoppedBy).toBe('DONE');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  // ⚠️ Un rejet interrompt le lot : la suite du lot taperait des adresses de la même liste,
  // et c'est précisément l'enchaînement de rejets qui abîme un domaine expéditeur.
  it('s’arrête au premier rejet et le rapporte', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect('p1') as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);
    prismaMock.prospectCampaign.update.mockResolvedValue({} as never);
    (sendCampaignMail as jest.Mock)
      .mockResolvedValueOnce(undefined as never)
      .mockRejectedValueOnce(new Error('550 mailbox unavailable'));

    const res = await service.sendMany(5);

    expect(res.sent).toBe(1);
    expect(res.bounced).toBe(1);
    expect(res.stoppedBy).toBe('BOUNCED');
  });

  it('compte les relances à part des premiers envois', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(prospect('p9') as never)
      .mockResolvedValue(null as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    const res = await service.sendMany(2);

    expect(res.sent).toBe(0);
    expect(res.followedUp).toBe(1);
  });

  it('borne le nombre demandé, quoi qu’on lui passe', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(null as never);

    expect((await service.sendMany(9999)).requested).toBe(MANUAL_SEND_MAX);
    expect((await service.sendMany(0)).requested).toBe(1);
    expect((await service.sendMany(Number.NaN)).requested).toBe(1);
  });

  // ⚠️ La suspension automatique (rejets en série) doit survivre au déclenchement manuel :
  // c'est le garde-fou qui vaut pour les DEUX chemins, le cron comme le bouton.
  it('refuse d’envoyer tant que la campagne est suspendue', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      campaign({ running: false, suspendedAt: new Date(), suspendedReason: '3 rejets' }) as never,
    );

    const res = await service.sendMany(5);

    expect(res.sent).toBe(0);
    expect(res.stoppedBy).toBe('SUSPENDED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  // ⚠️ `running` arme le CRON, pas le bouton : mettre la cadence en pause n'a pas à refuser à
  // l'humain un envoi qu'il demande explicitement — c'est tout le sens du drapeau.
  it('envoie même campagne en pause : c’est un geste humain, pas un automate', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ running: false }) as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect('p1') as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect((await service.sendMany(1)).sent).toBe(1);
  });

  it('sans compte d’envoi configuré, ne tente rien', async () => {
    (campaignMailerReady as jest.Mock).mockReturnValueOnce(false);
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);

    const res = await service.sendMany(3);

    expect(res.stoppedBy).toBe('NOT_CONFIGURED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });
});

describe('CampaignService.sendTo — envoi ciblé, hors file', () => {
  beforeEach(() => jest.clearAllMocks());

  const toSend = {
    id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX',
    demoClubId: null, status: 'TO_SEND', followUpAt: null,
  };
  const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000);
  const sentNoFollowUp = {
    id: 'p9', name: 'Padel Exemple', email: 'contact@exemple.fr', code: 'AB12CD',
    demoClubId: null, status: 'SENT', followUpAt: null, sentAt: daysAgo(FOLLOW_UP_AFTER_DAYS + 2),
  };

  it('envoie le premier email à CE prospect, sans passer par la file', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(toSend as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect(await service.sendTo('p1', 'FIRST')).toBe('SENT');
    expect(prismaMock.prospectClub.findFirst).not.toHaveBeenCalled();
    expect(sendCampaignMail).toHaveBeenCalledTimes(1);
  });

  // ⚠️ **Le délai de 10 jours vaut pour les DEUX chemins** (décision d'Emil, 2026-09-05) : le
  // geste ciblé choisit la CIBLE, jamais le délai. Il a d'abord été livré sans cette garde —
  // relancer un club trois jours après la première lettre, c'est le harceler, et c'est le
  // genre d'envoi qui vaut une plainte plutôt qu'une réponse.
  it('relance CE prospect une fois le délai passé', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(sentNoFollowUp as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    expect(await service.sendTo('p9', 'FOLLOW_UP')).toBe('FOLLOWED_UP');
    const arg = prismaMock.prospectClub.updateMany.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.followUpAt).toBeInstanceOf(Date);
  });

  // ⚠️ Le geste ciblé et le lot sont DEUX chemins qui lisent le même TO_SEND. Déclenchés à
  // quelques instants d'écart sur le même club, seule la réservation conditionnelle les
  // départage — sans elle, les deux envoyaient.
  it('perd la course contre un autre envoi → rien ne part, et ça se dit', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX',
        demoClubId: null, status: 'TO_SEND', followUpAt: null } as never);
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 0 } as never);

    expect(await service.sendTo('p1', 'FIRST')).toBe('ALREADY_SENT');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('refuse un premier envoi à qui l’a déjà reçu', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(sentNoFollowUp as never);

    await expect(service.sendTo('p9', 'FIRST')).rejects.toThrow('PROSPECT_NOT_ELIGIBLE');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('refuse une relance avant le délai, même ciblée', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { ...sentNoFollowUp, sentAt: daysAgo(FOLLOW_UP_AFTER_DAYS - 1) } as never);

    await expect(service.sendTo('p9', 'FOLLOW_UP')).rejects.toThrow('FOLLOW_UP_TOO_EARLY');
    expect(sendCampaignMail).not.toHaveBeenCalled();
    // ⚠️ Rien n'est réservé non plus : un refus ne doit pas consommer la relance du club.
    expect(prismaMock.prospectClub.updateMany).not.toHaveBeenCalled();
  });

  // ⚠️ Sans date d'envoi, on ne peut pas dire que 10 jours ont passé — donc on ne relance pas.
  it('refuse de relancer un prospect sans date d’envoi', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue({ ...sentNoFollowUp, sentAt: null } as never);

    await expect(service.sendTo('p9', 'FOLLOW_UP')).rejects.toThrow('FOLLOW_UP_TOO_EARLY');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  // ⚠️ La garde de non-répétition : `followUpAt` déjà posé interdit une 2ᵉ relance, même ciblée.
  it('refuse une seconde relance', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue({ ...sentNoFollowUp, followUpAt: new Date() } as never);

    await expect(service.sendTo('p9', 'FOLLOW_UP')).rejects.toThrow('PROSPECT_NOT_ELIGIBLE');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('prospect introuvable → erreur dédiée', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);

    await expect(service.sendTo('inconnu', 'FIRST')).rejects.toThrow('PROSPECT_NOT_FOUND');
  });

  it('respecte le quota du jour, comme le lot', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ dailyQuota: 2 }) as never);
    prismaMock.prospectClub.count.mockResolvedValue(2 as never);

    expect(await service.sendTo('p1', 'FIRST')).toBe('QUOTA_REACHED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });

  it('respecte la suspension automatique', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      campaign({ suspendedAt: new Date(), suspendedReason: '3 rejets' }) as never,
    );

    expect(await service.sendTo('p1', 'FIRST')).toBe('SUSPENDED');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });
});

describe('CampaignService.previewFor — relire la lettre', () => {
  beforeEach(() => jest.clearAllMocks());

  const fiche = {
    id: 'p1', name: 'Padel Altitude', code: 'K7M2QX', demoClubId: null,
  };

  it('rend les deux lettres, au nom de CE club', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(fiche as never);

    const out = await service.previewFor('p1');

    // ⚠️ Le club est nommé dans le CORPS de la lettre d'ouverture, pas dans son objet : depuis le
    // 2026-09-12 celui-ci est le même pour tous (« Le logiciel qui remplit aussi vos terrains »),
    // parce qu'un nom de club tombe après la coupe des ~35 caractères d'un téléphone. La relance,
    // elle, garde le nom dans son objet — elle s'adresse à quelqu'un qui a déjà reçu la première.
    expect(out.first.text).toContain('Padel Altitude');
    expect(out.followUp.subject).toContain('Padel Altitude');
    // Deux lettres bien distinctes, pas deux fois la même.
    expect(out.first.html).not.toBe(out.followUp.html);
    expect(out.first.html).toContain('<!doctype html>');
  });

  /**
   * ⚠️ LA garde qui compte : l'aperçu et l'envoi réel doivent composer la MÊME lettre. S'ils
   * divergent, l'écran donne à relire autre chose que ce qui est parti sous le nom d'Emil — et
   * rien à l'écran ne le dirait.
   */
  it('compose exactement la lettre que l’envoi réel expédie', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { ...fiche, email: 'contact@pa.fr', status: 'TO_SEND', followUpAt: null } as never,
    );
    prismaMock.prospectClub.update.mockResolvedValue({} as never);

    await service.sendTo('p1', 'FIRST');
    const parti = (sendCampaignMail as jest.Mock).mock.calls[0][0];

    const apercu = await service.previewFor('p1');
    expect(apercu.first.subject).toBe(parti.subject);
    expect(apercu.first.html).toBe(parti.html);
  });

  // ⚠️ Un aperçu n'est pas un envoi : il ne doit rien écrire, ni consommer le quota du jour.
  it('n’écrit rien et ne consomme pas le quota', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(fiche as never);

    await service.previewFor('p1');

    expect(sendCampaignMail).not.toHaveBeenCalled();
    expect(prismaMock.prospectClub.update).not.toHaveBeenCalled();
    expect(prismaMock.prospectClub.count).not.toHaveBeenCalled();
  });

  // ⚠️ Relire une lettre doit rester possible quand la campagne est suspendue ou le transport
  // absent : c'est précisément le moment où l'on cherche à comprendre ce qui est parti.
  it('reste consultable campagne suspendue et sans transport configuré', async () => {
    (campaignMailerReady as jest.Mock).mockReturnValue(false);
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      campaign({ suspendedAt: new Date(), suspendedReason: '3 rejets' }) as never,
    );
    prismaMock.prospectClub.findUnique.mockResolvedValue(fiche as never);

    const out = await service.previewFor('p1');
    expect(out.first.text).toContain('Padel Altitude');
    (campaignMailerReady as jest.Mock).mockReturnValue(true);
  });

  it('prospect introuvable → erreur dédiée', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(null as never);
    await expect(service.previewFor('inconnu')).rejects.toThrow('PROSPECT_NOT_FOUND');
  });
});

describe('CampaignService.overview', () => {
  beforeEach(() => jest.clearAllMocks());

  // ⚠️ Le compteur de l'écran doit compter EXACTEMENT ce que compte le quota, relances
  // comprises : deux comptages différents feraient dire à l'écran « 4 envoyés » pendant que la
  // campagne s'arrête à 20.
  it('compte le jour comme le quota le compte — envois ET relances', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(7 as never);

    const out = await service.overview();
    expect(out.sentToday).toBe(7);
    const where = prismaMock.prospectClub.count.mock.calls[0][0] as { where: { OR?: unknown[] } };
    expect(where.where.OR).toHaveLength(2);
  });
});

describe('CampaignService — suspension automatique', () => {
  beforeEach(() => jest.clearAllMocks());

  it(`suspend après ${MAX_BOUNCES_PER_DAY} rejets dans la journée`, async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValueOnce(5 as never).mockResolvedValueOnce(MAX_BOUNCES_PER_DAY as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue({ id: 'p1', name: 'X', email: 'a@b.fr', code: 'K7M2QX' } as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);
    prismaMock.prospectCampaign.update.mockResolvedValue({} as never);
    (sendCampaignMail as jest.Mock).mockRejectedValueOnce(new Error('550'));

    await service.sendNext();
    expect(prismaMock.prospectCampaign.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ running: false, suspendedReason: expect.stringContaining('rejet') }),
    }));
  });

  it('les deux seuils sont des constantes nommées', () => {
    expect(MAX_BOUNCES_PER_DAY).toBe(3);
    expect(MAX_BOUNCES_TOTAL).toBe(8);
  });
});

// ⚠️ GARDE RENVERSÉE le 2026-09-05 (décision d'Emil) : la campagne est de nouveau cadencée
// par un cron — la garde du 2026-09-01 (« aucun automate n'envoie ») est caduque. Ce qui doit
// être tenu maintenant, ce sont les trois propriétés dont dépend la réputation d'expédition :
// l'automate passe par le VERROU d'occurrence, son TTL reste inférieur à la période, et la
// cadence offre assez d'occasions pour ATTEINDRE le plafond quotidien.
// Ce test lit les sources (idiome `fontTitleUsage`).
describe('la cadence automatique et son verrou', () => {
  const src = (p: string) => readFileSync(join(__dirname, '..', '..', '..', p), 'utf8');

  /**
   * Le nombre de fois par jour où le cron tombe, pour une expression `*<slash>N H1-H2 * * *`.
   *
   * ⚠️ **C'est LUI le vrai plafond d'envoi, pas `dailyQuota`** : le job n'envoie qu'UN mail par
   * tick, donc un quota plus haut que le nombre d'occasions n'est jamais atteint — et personne
   * ne le voit, la campagne se contente d'avancer moins vite que ce que l'écran annonce.
   */
  const occasionsPerDay = (expression: string): number => {
    const m = expression.match(/^\*\/(\d+) (\d+)-(\d+) \* \* \*$/);
    if (!m) throw new Error(`expression cron non reconnue : ${expression}`);
    const step = Number(m[1]);
    const hours = Number(m[3]) - Number(m[2]) + 1;
    return Math.ceil(60 / step) * hours;
  };

  /** Le cron du job, tel qu'il est écrit dans la source : TTL du verrou + expression. */
  const cronArgs = () => {
    const m = src('jobs/prospectCampaign.job.ts')
      .match(/cronOnce\(\s*'prospection',\s*(\d+),\s*'([^']+)'/);
    expect(m).not.toBeNull();
    const [, ttl, expression] = m as RegExpMatchArray;
    return { ttl: Number(ttl), expression, stepSeconds: Number(expression.match(/^\*\/(\d+)/)![1]) * 60 };
  };

  /**
   * Le plafond quotidien vit en BASE (`ProspectCampaign.dailyQuota`) ; le schéma en porte le
   * défaut, c'est la seule référence côté code. ⚠️ Changer la valeur en base sans le défaut du
   * schéma laisserait toute base neuve — préprod, poste de dev — sur l'ancien plafond.
   */
  const schemaDailyQuota = (): number => {
    const schema = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'prisma', 'schema.prisma'), 'utf8',
    );
    const m = schema.match(/dailyQuota\s+Int\s+@default\((\d+)\)/);
    expect(m).not.toBeNull();
    return Number((m as RegExpMatchArray)[1]);
  };

  it('le cron de prospection est enregistré au démarrage', () => {
    expect(src('app.ts')).toContain('startProspectCampaignJob');
    expect(src('app.ts')).toContain('prospectCampaign.job');
  });

  it('il passe par cronOnce, et son TTL reste inférieur à la période', () => {
    const job = src('jobs/prospectCampaign.job.ts');
    // ⚠️ `cronOnce`, jamais `cron.schedule` : node-cron déclenche dans CHAQUE worker, et un
    // envoi de prospection dupliqué, c'est le même club démarché deux fois.
    expect(job).toMatch(/cronOnce\(\s*'prospection'/);
    expect(job).not.toMatch(/cron\.schedule\(/);

    const { ttl, stepSeconds } = cronArgs();
    // ⚠️ Le verrou doit expirer AVANT le tick suivant, sinon un worker garderait le verrou
    // d'une occurrence sur la suivante et sauterait un envoi.
    expect(ttl).toBeLessThan(stepSeconds);
    // ...et rester au-dessus de la durée d'un envoi (timeouts SMTP cumulés, ~30 s au pire),
    // sinon deux workers enverraient au même club.
    expect(ttl).toBeGreaterThan(60);
  });

  // ⚠️ Plafond porté à 40/jour le 2026-09-08 (décision d'Emil). La limite qui compte n'est pas
  // celle-ci mais le FOURNISSEUR (boîte de correspondance Infomaniak/OVH, CGU contre l'envoi en
  // masse) et la réputation de `palova.fr`, partagée avec les emails transactionnels des vrais
  // clubs. Ne pas monter plus haut sans sortir la campagne de ce domaine.
  it('le plafond quotidien est de 40, et la cadence offre assez d’occasions pour l’atteindre', () => {
    expect(schemaDailyQuota()).toBe(40);
    // ⚠️ Monter le quota sans resserrer le cron ne change RIEN : un tick = un mail.
    expect(occasionsPerDay(cronArgs().expression)).toBeGreaterThanOrEqual(schemaDailyQuota());
  });
});

// ⚠️ UNE SEULE LETTRE (décision d'Emil, 2026-12-05) : le test A/B est fini, la lettre HTML part
// chez tout le monde, y compris chez un club tiré SHORT avant la fin du test.
describe('CampaignService — une seule lettre, la lettre HTML', () => {
  beforeEach(() => jest.clearAllMocks());

  const pret = (prospect: Record<string, unknown>) => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect as never);
    prismaMock.prospectClub.update.mockResolvedValue({} as never);
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
  };
  const envoye = () => (sendCampaignMail as jest.Mock).mock.calls[0][0];
  const reserve = () => (prismaMock.prospectClub.updateMany as jest.Mock).mock.calls[0][0].data;

  const base = { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', code: 'K7M2QX' };

  it.each(['LONG', 'SHORT', null])('variante en base %s → la lettre HTML part', async (v) => {
    pret({ ...base, letterVariant: v });
    expect(await service.sendNext()).toBe('SENT');
    expect(envoye().html).toContain('<');
  });

  // La variante enregistrée dit ce qui est RÉELLEMENT parti, dans la même écriture que `sentAt`.
  it('la réservation enregistre LONG, même pour un club tiré SHORT', async () => {
    pret({ ...base, letterVariant: 'SHORT' });
    expect(await service.sendNext()).toBe('SENT');
    expect(reserve().letterVariant).toBe('LONG');
    expect(reserve().sentAt).toBeInstanceOf(Date);
  });

  // ⚠️ La relance ne touche PAS à la variante enregistrée au premier envoi.
  it('la relance ne réécrit jamais la variante', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(3 as never);
    prismaMock.prospectClub.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ ...base, letterVariant: 'SHORT' } as never);
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);

    expect(await service.sendNext()).toBe('FOLLOWED_UP');
    expect(reserve()).not.toHaveProperty('letterVariant');
    expect(reserve().followUpAt).toBeInstanceOf(Date);
  });
});

describe('un prospect INBOUND n’est jamais démarché', () => {
  beforeEach(() => jest.clearAllMocks());

  it('la campagne ne lit que TO_SEND et SENT', () => {
    const src = readFileSync(join(__dirname, '../campaign.service.ts'), 'utf8');
    // Les deux seules portes d'entrée de la campagne. Un troisième statut lu ici ferait écrire
    // à des gens qui sont venus d'eux-mêmes.
    const reads = [...src.matchAll(/status:\s*'([A-Z_]+)'/g)].map((m) => m[1]);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads).not.toContain('INBOUND');
  });

  it.each(['FIRST', 'FOLLOW_UP'] as const)('envoi ciblé (%s) → PROSPECT_NOT_ELIGIBLE', async (kind) => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findUnique.mockResolvedValue({
      id: 'p1', name: 'TC Exemple', email: 'g@tc-exemple.fr', code: 'K7M2QX', demoClubId: null,
      status: 'INBOUND', followUpAt: null, sentAt: new Date(Date.now() - 30 * 24 * 3600 * 1000),
    } as never);

    await expect(service.sendTo('p1', kind)).rejects.toThrow('PROSPECT_NOT_ELIGIBLE');
    expect(sendCampaignMail).not.toHaveBeenCalled();
  });
});

// La lettre « ouverture prochaine » (2026-12-06) : posée à la main sur un club pas encore ouvert.
describe('CampaignService — la lettre « ouverture prochaine »', () => {
  beforeEach(() => jest.clearAllMocks());

  const pret = (prospect: Record<string, unknown>, demoSlug: string | null) => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign() as never);
    prismaMock.prospectClub.count.mockResolvedValue(0 as never);
    prismaMock.prospectClub.findFirst.mockResolvedValue(prospect as never);
    prismaMock.prospectClub.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.club.findUnique.mockResolvedValue((demoSlug ? { slug: demoSlug } : null) as never);
  };
  const envoye = () => (sendCampaignMail as jest.Mock).mock.calls[0][0];
  const reserve = () => (prismaMock.prospectClub.updateMany as jest.Mock).mock.calls[0][0].data;
  const base = { id: 'p1', name: 'Vibora Padel Club', email: 'c@vibora.fr', code: 'K7M2QX' };

  it('avec sa démo : bouton gérant, objet dédié, variante OPENING enregistrée', async () => {
    pret({ ...base, letterVariant: 'OPENING', demoClubId: 'club-demo-1' }, 'demo-vibora');
    expect(await service.sendNext()).toBe('SENT');
    expect(envoye().html).toContain('/api/invite/gerant?t=');
    expect(envoye().html).toContain('Ouvrir votre espace g&eacute;rant');
    expect(envoye().subject).toContain('ouvre bientôt');
    expect(reserve().letterVariant).toBe('OPENING');
  });

  // ⚠️ Sans démo dédiée, le bouton n'ouvrirait rien : la lettre habituelle part, et c'est elle
  // que la réservation enregistre.
  it('sans démo : la lettre habituelle, enregistrée LONG', async () => {
    pret({ ...base, letterVariant: 'OPENING', demoClubId: null }, null);
    expect(await service.sendNext()).toBe('SENT');
    expect(envoye().html).not.toContain('/api/invite/gerant');
    expect(reserve().letterVariant).toBe('LONG');
  });

  it('l’aperçu montre la même lettre que l’envoi', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(
      { ...base, letterVariant: 'OPENING', demoClubId: 'club-demo-1' } as never);
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'demo-vibora' } as never);
    const { first } = await service.previewFor('p1');
    expect(first.html).toContain('/api/invite/gerant?t=');
  });
});

describe('CampaignService.start (Lancer / Réactiver)', () => {
  beforeEach(() => { prismaMock.prospectCampaign.upsert.mockResolvedValue(campaign() as never); });

  it('réactiver une campagne SUSPENDUE remet le compteur de rejets à zéro', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(
      campaign({ running: false, bounceTotal: 85, suspendedAt: new Date(), suspendedReason: '85 rejets' }) as never);
    await service.start();
    expect(prismaMock.prospectCampaign.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { running: true, suspendedAt: null, suspendedReason: null, bounceTotal: 0 },
    }));
  });

  it('reprendre après une simple pause garde le compteur', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(campaign({ running: false, bounceTotal: 2 }) as never);
    await service.start();
    expect(prismaMock.prospectCampaign.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { running: true, suspendedAt: null, suspendedReason: null },
    }));
  });

  it('première mise en route : création sans compteur à remettre', async () => {
    prismaMock.prospectCampaign.findUnique.mockResolvedValue(null as never);
    await service.start();
    expect(prismaMock.prospectCampaign.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { running: true, suspendedAt: null, suspendedReason: null },
    }));
  });

  it('sans transport configuré : refus, rien n’est écrit', async () => {
    (campaignMailerReady as jest.Mock).mockReturnValueOnce(false);
    await expect(service.start()).rejects.toThrow('CAMPAIGN_SMTP_NOT_CONFIGURED');
    expect(prismaMock.prospectCampaign.upsert).not.toHaveBeenCalled();
  });
});
