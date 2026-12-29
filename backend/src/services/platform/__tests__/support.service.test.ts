import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

jest.mock('../../../email/mailer', () => ({ sendMail: jest.fn().mockResolvedValue(undefined) }));
const { sendMail } = require('../../../email/mailer');

import { SupportService, buildIssuePayload, buildInquiryPayload } from '../support.service';
import type { AttachmentRef } from '../supportAttachment';

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

const CTX = { clubName: 'Padel Arena Paris', clubSlug: 'padel-arena-paris', senderName: 'Jean Dupont', senderEmail: 'jean@x.fr', senderRole: 'STAFF', activeMemberCount: 87 as number | null };
const INPUT = { category: 'BUG' as const, subject: 'Planning cassé', description: 'Le planning ne charge plus\nsur mobile.' };

describe('buildIssuePayload (pur)', () => {
  it('construit titre, label et body avec description citée', () => {
    const p = buildIssuePayload(CTX, INPUT, '2026-07-19T10:00:00.000Z');
    expect(p.title).toBe('[Bug] Planning cassé — Padel Arena Paris');
    expect(p.labels).toEqual(['bug']);
    expect(p.body).toContain('**Club** : Padel Arena Paris (padel-arena-paris.palova.fr)');
    expect(p.body).toContain('**Expéditeur** : Jean Dupont (jean@x.fr) — STAFF');
    expect(p.body).toContain('**Membres actifs** : 87');
    expect(p.body).toContain('> Le planning ne charge plus');
    expect(p.body).toContain('> sur mobile.');
  });

  it('membres actifs inconnus → « ? » (jamais bloquant)', () => {
    const p = buildIssuePayload({ ...CTX, activeMemberCount: null }, INPUT, '2026-07-19T10:00:00.000Z');
    expect(p.body).toContain('**Membres actifs** : ?');
  });
});

describe('buildIssuePayload — pièces jointes', () => {
  const IMG: AttachmentRef[] = [{ url: 'https://api.palova.fr/api/support/attachments/a.png?t=x', kind: 'image', label: 'ecran.png' }];
  const PDF: AttachmentRef[] = [{ url: 'https://api.palova.fr/api/support/attachments/b.pdf?t=y', kind: 'pdf', label: 'reglement.pdf' }];

  it('sans pièce jointe : pas de section', () => {
    const p = buildIssuePayload(CTX, INPUT, '2026-07-19T10:00:00.000Z');
    expect(p.body).not.toContain('Pièces jointes');
  });

  it('avec une image : vignette markdown + date de péremption', () => {
    const p = buildIssuePayload(CTX, INPUT, '2026-08-05T10:00:00.000Z', IMG);
    expect(p.body).toContain("**Pièces jointes** — conservées jusqu'au 05/08/2027");
    expect(p.body).toContain('![ecran.png](https://api.palova.fr/api/support/attachments/a.png?t=x)');
  });

  it('avec un PDF : lien simple, pas de vignette', () => {
    const p = buildIssuePayload(CTX, INPUT, '2026-08-05T10:00:00.000Z', PDF);
    expect(p.body).toContain('[reglement.pdf](https://api.palova.fr/api/support/attachments/b.pdf?t=y)');
    expect(p.body).not.toContain('![reglement.pdf]');
  });
});

describe('SupportService.createTicket', () => {
  let service: SupportService;

  beforeEach(() => {
    service = new SupportService();
    fetchMock.mockReset();
    (sendMail as jest.Mock).mockClear().mockResolvedValue(undefined);
    process.env.GITHUB_SUPPORT_TOKEN = 'ghp_test';
    process.env.GITHUB_SUPPORT_REPO = 'votre-compte/palova-support';
    prismaMock.club.findUnique.mockResolvedValue({ name: 'Padel Arena Paris', slug: 'padel-arena-paris', activeMemberCount: 87 } as any);
    prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, firstName: 'Jean', lastName: 'Dupont', email: 'jean@x.fr' } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue({ role: 'STAFF' } as any);
  });

  afterEach(() => {
    delete process.env.GITHUB_SUPPORT_TOKEN;
    delete process.env.GITHUB_SUPPORT_REPO;
  });

  it('succès GitHub : appelle l API avec token + payload, renvoie le numéro, accuse réception', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ number: 42 }) });
    const r = await service.createTicket('club-demo', 'user-1', INPUT);
    expect(r).toEqual({ number: 42 });
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.github.com/repos/votre-compte/palova-support/issues');
    expect(opts.headers.Authorization).toBe('Bearer ghp_test');
    const body = JSON.parse(opts.body);
    expect(body.title).toBe('[Bug] Planning cassé — Padel Arena Paris');
    expect(body.labels).toEqual(['bug']);
    await new Promise((r2) => setImmediate(r2)); // accusé best-effort
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'jean@x.fr', subject: expect.stringContaining('#42') }));
  });

  it('GitHub en échec : repli email au support, renvoie number null', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    const r = await service.createTicket('club-demo', 'user-1', INPUT);
    expect(r).toEqual({ number: null });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'contact@palova.fr', subject: '[Bug] Planning cassé — Padel Arena Paris' }));
  });

  it('GitHub ET repli email en échec : SUPPORT_UNAVAILABLE', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    (sendMail as jest.Mock).mockRejectedValue(new Error('smtp down'));
    await expect(service.createTicket('club-demo', 'user-1', INPUT)).rejects.toThrow('SUPPORT_UNAVAILABLE');
  });

  it('sans token (dev) : pas de fetch, pas de repli, number null', async () => {
    delete process.env.GITHUB_SUPPORT_TOKEN;
    const r = await service.createTicket('club-demo', 'user-1', INPUT);
    expect(r).toEqual({ number: null });
    expect(fetchMock).not.toHaveBeenCalled();
    await new Promise((r2) => setImmediate(r2));
    // seul l'accusé part (pas le repli contact@)
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect((sendMail as jest.Mock).mock.calls[0][0].to).toBe('jean@x.fr');
  });

  it('en production, GitHub non configuré : repli email au support (aucun ticket perdu)', async () => {
    delete process.env.GITHUB_SUPPORT_TOKEN;
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      const r = await service.createTicket('club-demo', 'user-1', INPUT);
      expect(r).toEqual({ number: null });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
        to: 'contact@palova.fr', subject: '[Bug] Planning cassé — Padel Arena Paris',
      }));
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prev;
    }
  });

  it('échec de l accusé de réception : le ticket réussit quand même', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ number: 7 }) });
    (sendMail as jest.Mock).mockRejectedValue(new Error('smtp down'));
    await expect(service.createTicket('club-demo', 'user-1', INPUT)).resolves.toEqual({ number: 7 });
  });

  it('transmet les pièces jointes au payload GitHub', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ number: 42 }) });
    const attachments: AttachmentRef[] = [{ url: 'https://api.palova.fr/x.png?t=y', kind: 'image', label: 'x.png' }];

    await service.createTicket('club-demo', 'user-1', INPUT, attachments);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.body).toContain('![x.png](https://api.palova.fr/x.png?t=y)');
  });

  it.each([
    [{ ...INPUT, category: 'NOPE' as never }],
    [{ ...INPUT, subject: 'ab' }],
    [{ ...INPUT, subject: 'x'.repeat(121) }],
    [{ ...INPUT, description: 'court' }],
    [{ ...INPUT, description: 'x'.repeat(5001) }],
  ])('validation refusée → VALIDATION_ERROR (%#)', async (bad) => {
    await expect(service.createTicket('club-demo', 'user-1', bad)).rejects.toThrow('VALIDATION_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('buildInquiryPayload (formulaire public /contact)', () => {
  const input = { name: 'Camille Rey', email: 'cam@club.fr', club: 'Padel Riviera', message: 'Bonjour\n# pas un titre' };
  const NOW = '2026-08-03T10:00:00.000Z';

  it('titre, label prospect et coordonnées en en-tête', () => {
    const p = buildInquiryPayload(input, NOW);
    expect(p.title).toBe('[Prospect] Padel Riviera');
    expect(p.labels).toEqual(['prospect']);
    expect(p.body).toContain('**Nom** : Camille Rey');
    expect(p.body).toContain('**E-mail** : cam@club.fr');
  });

  // ⚠️ Une saisie ANONYME mérite encore moins de confiance qu'un ticket club : sans la citation,
  // n'importe qui pourrait forger titres et mentions dans nos issues.
  it('cite le message', () => {
    const p = buildInquiryPayload(input, NOW);
    expect(p.body).toContain('> Bonjour');
    expect(p.body).toContain('> # pas un titre');
    expect(p.body).not.toMatch(/^# pas un titre$/m);
  });

  it('sans club, le titre retombe sur le nom', () => {
    expect(buildInquiryPayload({ ...input, club: '' }, NOW).title).toBe('[Prospect] Camille Rey');
  });
});

describe('buildInquiryPayload — pièces jointes', () => {
  it('avec une pièce jointe : section ajoutée en fin de corps', () => {
    const input = { name: 'Camille Rey', email: 'cam@club.fr', club: 'Padel Riviera', message: 'Bonjour' };
    const attachments: AttachmentRef[] = [{ url: 'https://api.palova.fr/api/support/attachments/c.png?t=z', kind: 'image', label: 'devis.png' }];

    const p = buildInquiryPayload(input, '2026-08-05T10:00:00.000Z', attachments);

    expect(p.body).toContain('![devis.png](https://api.palova.fr/api/support/attachments/c.png?t=z)');
  });
});
