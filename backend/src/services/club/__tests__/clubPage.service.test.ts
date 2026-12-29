import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ClubPageService } from '../clubPage.service';

const svc = new ClubPageService();

const activeClub = { id: 'club-1', status: 'ACTIVE' };

const socleClubFields = {
  id: 'club-1', status: 'ACTIVE', name: 'Padel Arena', slug: 'arena', timezone: 'Europe/Paris',
  publicBookingDays: 7, memberBookingDays: 14,
  bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8, memberReleaseHour: 7,
  bookingQuotas: null, offPeakHours: null,
  cancellationCutoffHours: 24, playerChangeCutoffHours: 0,
  refundOnCancelWithinCutoff: true, requireOnlinePayment: false, stripeAccountStatus: 'NONE',
  levelSystemEnabled: true,
  legalEmail: 'contact@arena.fr', legalPhone: null, contactEmail: null, contactPhone: null, openingHoursText: null,
  clubSports: [],
};

/** Mocke les 4 comptages + le findMany FAQ appelés par getPublicFaq/loadHelpFacts. */
function mockHelpFacts() {
  prismaMock.packageTemplate.count.mockResolvedValue(0);
  prismaMock.subscriptionPlan.count.mockResolvedValue(0);
  prismaMock.coach.count.mockResolvedValue(0);
  prismaMock.clubEvent.count.mockResolvedValue(0);
  prismaMock.clubFaqItem.findMany.mockResolvedValue([] as any);
}

const templateClubFields = {
  id: 'club-1', name: 'Padel Arena', legalEntityName: 'Padel Arena SAS', legalForm: 'SAS',
  siret: '123', vatNumber: null, legalRepresentative: 'Camille', legalEmail: 'c@a.fr',
  legalPhone: null, address: '12 rue', city: 'Lyon',
};

describe('ClubPageService.getPublicPage', () => {
  it('CLUB_NOT_FOUND si le club est introuvable / suspendu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(svc.getPublicPage('arena', 'CGV')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('PAGE_NOT_FOUND si aucune page OFFRES publiée (pas de repli commercial)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(activeClub as any);
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    await expect(svc.getPublicPage('arena', 'OFFRES')).rejects.toThrow('PAGE_NOT_FOUND');
    const arg = (prismaMock.clubPage.findFirst as jest.Mock).mock.calls[0][0];
    expect(arg.where).toMatchObject({ clubId: 'club-1', kind: 'OFFRES', published: true });
  });

  it('renvoie la page publiée (kind, markdown, updatedAt, isFallback false)', async () => {
    const when = new Date('2026-06-16T00:00:00Z');
    prismaMock.club.findUnique.mockResolvedValue(activeClub as any);
    prismaMock.clubPage.findFirst.mockResolvedValue({ kind: 'CGV', bodyMarkdown: '# CGV', published: true, updatedAt: when } as any);
    await expect(svc.getPublicPage('arena', 'CGV')).resolves.toEqual({ kind: 'CGV', bodyMarkdown: '# CGV', updatedAt: when, isFallback: false });
  });
});

describe('ClubPageService.getPublicPage — repli légal', () => {
  // Socle légal COMPLET (les 6 champs de LEGAL_SOCLE_SELECT non vides) : ces fixtures
  // exercent le repli « modèle Palova rendu avec les coordonnées du club », pas le repli
  // hébergeur — cf. bloc dédié ci-dessous pour le socle incomplet.
  const legalClubFields = {
    id: 'c1', status: 'ACTIVE', name: 'Padel Arena',
    legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', vatNumber: null,
    legalRepresentative: 'Camille', legalEmail: 'c@a.fr', legalPhone: '01', address: '12 rue', city: 'Paris',
    mediatorName: 'CM2C', mediatorUrl: null,
  };

  it('page non publiée + kind légal → modèle rendu avec isFallback', async () => {
    prismaMock.club.findUnique.mockResolvedValue(legalClubFields as any);
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    const p = await svc.getPublicPage('padel-arena', 'CGV');
    expect(p.isFallback).toBe(true);
    expect(p.updatedAt).toBeNull();
    expect(p.bodyMarkdown).toContain('Arena SAS');
  });

  it.each(['CGV', 'MENTIONS_LEGALES', 'CONFIDENTIALITE'] as const)(
    '%s non publiée → repli sur le modèle Palova (isFallback true, corps non vide)',
    async (kind) => {
      prismaMock.club.findUnique.mockResolvedValue(legalClubFields as any);
      prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
      const p = await svc.getPublicPage('padel-arena', kind);
      expect(p.kind).toBe(kind);
      expect(p.isFallback).toBe(true);
      expect(p.updatedAt).toBeNull();
      expect(p.bodyMarkdown).toContain('Arena SAS');
      expect(p.bodyMarkdown.trim().length).toBeGreaterThan(0);
    },
  );

  it('page publiée → contenu du club, isFallback false', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', name: 'X',
      legalEntityName: null, legalForm: null, siret: null, vatNumber: null, legalRepresentative: null,
      legalEmail: null, legalPhone: null, address: '', city: null, mediatorName: null, mediatorUrl: null,
    } as any);
    prismaMock.clubPage.findFirst.mockResolvedValue({ kind: 'CGV', bodyMarkdown: '# Mes CGV', updatedAt: new Date() } as any);
    const p = await svc.getPublicPage('x', 'CGV');
    expect(p.isFallback).toBe(false);
    expect(p.bodyMarkdown).toBe('# Mes CGV');
  });

  it('OFFRES non publiée → PAGE_NOT_FOUND (pas de repli commercial)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', name: 'X',
      legalEntityName: null, legalForm: null, siret: null, vatNumber: null, legalRepresentative: null,
      legalEmail: null, legalPhone: null, address: '', city: null, mediatorName: null, mediatorUrl: null,
    } as any);
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    await expect(svc.getPublicPage('x', 'OFFRES')).rejects.toThrow('PAGE_NOT_FOUND');
  });

  it('socle légal incomplet → repli hébergeur (jamais "[à compléter]"), isFallback true', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', name: 'Padel Arena',
      legalEntityName: null, legalForm: null, siret: null, vatNumber: null,
      legalRepresentative: null, legalEmail: null, legalPhone: null, address: '12 rue', city: 'Paris',
      mediatorName: null, mediatorUrl: null,
    } as any);
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    const p = await svc.getPublicPage('padel-arena', 'CGV');
    expect(p.isFallback).toBe(true);
    expect(p.bodyMarkdown).not.toContain('[à compléter]');
    expect(p.bodyMarkdown).toContain('Palova détient les données');
    expect(p.bodyMarkdown).not.toMatch(/Norvilr|123456789/);
  });

  it('socle légal complet → repli modèle Palova habituel (rendu avec les coordonnées du club)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', status: 'ACTIVE', name: 'Padel Arena',
      legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', vatNumber: null,
      legalRepresentative: 'Cam', legalEmail: 'c@a.fr', legalPhone: '01', address: '12 rue', city: 'Paris',
      mediatorName: 'CM2C', mediatorUrl: null,
    } as any);
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    const p = await svc.getPublicPage('padel-arena', 'CGV');
    expect(p.isFallback).toBe(true);
    expect(p.bodyMarkdown).toContain('Arena SAS');
  });
});

describe('ClubPageService.getPublicFaq', () => {
  it('CLUB_NOT_FOUND si club introuvable', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(svc.getPublicFaq('arena')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('fusionne le socle interpolé et les items publiés du club (triés)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
    mockHelpFacts();
    prismaMock.clubFaqItem.findMany.mockResolvedValue([
      { id: 'f1', question: 'Parking ?', answerMarkdown: 'Oui, gratuit.', category: 'Accès', published: true, socleId: null },
    ] as any);
    const res = await svc.getPublicFaq('arena');
    expect(res.socle.length).toBeGreaterThan(5);
    expect(res.socle.find((s) => s.id === 'annuler')!.answer).toContain('24'); // interpolé
    expect(res.custom).toEqual([{ id: 'f1', category: 'Accès', question: 'Parking ?', answer: 'Oui, gratuit.' }]);
    const arg = (prismaMock.clubFaqItem.findMany as jest.Mock).mock.calls[0][0];
    // ⚠️ PAS de published:true dans le where : une surcharge masquante doit être LUE
    // pour retirer sa réponse du socle, pas juste ignorée par la requête.
    expect(arg.where).toEqual({ clubId: 'club-1' });
    expect(arg.orderBy).toEqual({ sortOrder: 'asc' });
  });

  it('une question propre au club NON publiée reste absente de custom', async () => {
    prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
    mockHelpFacts();
    prismaMock.clubFaqItem.findMany.mockResolvedValue([
      { id: 'f2', question: 'Brouillon ?', answerMarkdown: '…', category: null, published: false, socleId: null },
    ] as any);
    const res = await svc.getPublicFaq('arena');
    expect(res.custom).toEqual([]);
  });

  describe('surcharge du socle', () => {
    it('published=false masque la réponse de Palova', async () => {
      prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([
        { id: 'o1', question: '', answerMarkdown: '', category: null, published: false, socleId: 'fenetre' },
      ] as any);
      const res = await svc.getPublicFaq('arena');
      expect(res.socle.map((e) => e.id)).not.toContain('fenetre');
    });

    it('une réponse du club remplace celle de Palova, à la même place, la QUESTION reste celle du socle', async () => {
      prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([
        { id: 'o1', question: 'ignorée', answerMarkdown: 'Chez nous, aucun remboursement.', category: null, published: true, socleId: 'remboursement' },
      ] as any);
      const res = await svc.getPublicFaq('arena');
      const idx = res.socle.findIndex((e) => e.id === 'remboursement');
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(res.socle[idx].answer).toBe('Chez nous, aucun remboursement.');
      expect(res.socle[idx].question).toMatch(/remboursé/i);
    });

    it('une surcharge ne ressuscite PAS une entrée dont la condition est fausse', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ ...socleClubFields, stripeAccountStatus: 'NONE' } as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([
        { id: 'o1', question: 'ignorée', answerMarkdown: 'Notre politique maison.', category: null, published: true, socleId: 'securite-paiement' },
      ] as any);
      const res = await svc.getPublicFaq('arena');
      expect(res.socle.map((e) => e.id)).not.toContain('securite-paiement');
    });

    it('une entrée « à remplir » sort avec la réponse du club', async () => {
      prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([
        { id: 'o1', question: 'ignorée', answerMarkdown: 'Parking gratuit, 40 places.', category: null, published: true, socleId: 'acces-parking' },
      ] as any);
      const res = await svc.getPublicFaq('arena');
      const e = res.socle.find((x) => x.id === 'acces-parking');
      expect(e?.answer).toBe('Parking gratuit, 40 places.');
    });

    it('une entrée « à remplir » sans réponse du club n’apparaît jamais', async () => {
      prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([]);
      const res = await svc.getPublicFaq('arena');
      expect(res.socle.map((e) => e.id)).not.toContain('acces-parking');
    });

    it('les questions propres au club (socleId null) restent servies à part de la surcharge', async () => {
      prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
      mockHelpFacts();
      prismaMock.clubFaqItem.findMany.mockResolvedValue([
        { id: 'f1', question: 'Y a-t-il un distributeur ?', answerMarkdown: 'Oui, au club-house.', category: 'Le club', published: true, socleId: null },
      ] as any);
      const res = await svc.getPublicFaq('arena');
      expect(res.custom).toHaveLength(1);
      expect(res.custom[0].question).toBe('Y a-t-il un distributeur ?');
    });
  });

  it('lit le contexte en un nombre de requêtes CONSTANT, quel que soit le contenu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any);
    mockHelpFacts();
    const mocks = [
      prismaMock.club.findUnique, prismaMock.packageTemplate.count, prismaMock.subscriptionPlan.count,
      prismaMock.coach.count, prismaMock.clubEvent.count, prismaMock.clubFaqItem.findMany,
    ] as jest.Mock[];
    mocks.forEach((m) => m.mockClear());
    prismaMock.club.findUnique.mockResolvedValue(socleClubFields as any); // ré-armer après mockClear
    await svc.getPublicFaq('arena');
    const total = mocks.reduce((n, m) => n + m.mock.calls.length, 0);
    expect(total).toBeLessThanOrEqual(6);
  });

  it('un club actif sur Stripe voit la rubrique paiement en ligne', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...socleClubFields, stripeAccountStatus: 'ACTIVE' } as any);
    mockHelpFacts();
    const res = await svc.getPublicFaq('arena');
    expect(res.socle.map((s) => s.id)).toContain('securite-paiement');
  });

  it('un club sans Stripe actif ne voit PAS la rubrique paiement en ligne', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ ...socleClubFields, stripeAccountStatus: 'NONE' } as any);
    mockHelpFacts();
    const res = await svc.getPublicFaq('arena');
    expect(res.socle.map((s) => s.id)).not.toContain('securite-paiement');
  });
});

describe('ClubPageService.upsertPage', () => {
  it('VALIDATION_ERROR si markdown vide', async () => {
    await expect(svc.upsertPage('club-1', 'CGV', { bodyMarkdown: '   ' })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('upsert avec source CUSTOM et le markdown fourni', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1' } as any);
    await svc.upsertPage('club-1', 'CGV', { bodyMarkdown: '# Mes CGV', published: true });
    const arg = (prismaMock.clubPage.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.where).toEqual({ clubId_kind: { clubId: 'club-1', kind: 'CGV' } });
    expect(arg.create).toMatchObject({ clubId: 'club-1', kind: 'CGV', bodyMarkdown: '# Mes CGV', published: true, source: 'CUSTOM' });
    expect(arg.update).toMatchObject({ bodyMarkdown: '# Mes CGV', published: true, source: 'CUSTOM' });
  });
});

describe('ClubPageService.renderTemplate', () => {
  it('CLUB_NOT_FOUND si club introuvable', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(svc.renderTemplate('club-1', 'MENTIONS_LEGALES')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('renvoie le markdown du modèle interpolé', async () => {
    prismaMock.club.findUnique.mockResolvedValue(templateClubFields as any);
    const md = await svc.renderTemplate('club-1', 'MENTIONS_LEGALES');
    expect(md).toContain('Padel Arena SAS');
    expect(md).toContain('Mentions légales');
  });
});

describe('ClubPageService — FAQ CRUD', () => {
  it('createFaqItem : VALIDATION_ERROR si question ou réponse vide', async () => {
    await expect(svc.createFaqItem('club-1', { question: '  ', answerMarkdown: 'x' })).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.createFaqItem('club-1', { question: 'Q', answerMarkdown: '  ' })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('createFaqItem : place l\'item en fin de liste (sortOrder = max+1)', async () => {
    prismaMock.clubFaqItem.findFirst.mockResolvedValue({ sortOrder: 4 } as any);
    prismaMock.clubFaqItem.create.mockResolvedValue({ id: 'f9' } as any);
    await svc.createFaqItem('club-1', { question: 'Q', answerMarkdown: 'A', category: 'Accès' });
    const arg = (prismaMock.clubFaqItem.create as jest.Mock).mock.calls[0][0];
    expect(arg.data).toMatchObject({ clubId: 'club-1', question: 'Q', answerMarkdown: 'A', category: 'Accès', sortOrder: 5 });
  });

  it('updateFaqItem : FAQ_ITEM_NOT_FOUND si l\'item n\'appartient pas au club', async () => {
    prismaMock.clubFaqItem.findUnique.mockResolvedValue({ clubId: 'autre' } as any);
    await expect(svc.updateFaqItem('f1', 'club-1', { question: 'Q' })).rejects.toThrow('FAQ_ITEM_NOT_FOUND');
  });

  it('deleteFaqItem : FAQ_ITEM_NOT_FOUND si introuvable', async () => {
    prismaMock.clubFaqItem.findUnique.mockResolvedValue(null as any);
    await expect(svc.deleteFaqItem('f1', 'club-1')).rejects.toThrow('FAQ_ITEM_NOT_FOUND');
  });

  it('reorderFaq : met à jour sortOrder selon l\'ordre fourni (scopé club)', async () => {
    prismaMock.$transaction.mockImplementation(async (ops: any) => ops);
    await svc.reorderFaq('club-1', ['b', 'a', 'c']);
    const ops = (prismaMock.$transaction as jest.Mock).mock.calls[0][0];
    expect(prismaMock.clubFaqItem.updateMany).toHaveBeenCalledTimes(3);
    const calls = (prismaMock.clubFaqItem.updateMany as jest.Mock).mock.calls;
    expect(calls[0][0]).toEqual({ where: { id: 'b', clubId: 'club-1' }, data: { sortOrder: 0 } });
    expect(calls[1][0]).toEqual({ where: { id: 'a', clubId: 'club-1' }, data: { sortOrder: 1 } });
    expect(calls[2][0]).toEqual({ where: { id: 'c', clubId: 'club-1' }, data: { sortOrder: 2 } });
  });
});

describe('ClubPageService.resolveLegalRevision', () => {
  it('page publiée existante → matérialise la révision avec son propre bodyMarkdown/source', async () => {
    prismaMock.clubPage.findFirst.mockResolvedValue({ bodyMarkdown: '# Mes CGV', source: 'CUSTOM' } as any);
    prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-1' } as any);
    const id = await svc.resolveLegalRevision('club-1', 'CGV');
    expect(id).toBe('rev-1');
    const arg = (prismaMock.clubPageRevision.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.create).toMatchObject({ clubId: 'club-1', kind: 'CGV', bodyMarkdown: '# Mes CGV', source: 'CUSTOM' });
  });

  it('pas de page publiée → rend le modèle Palova et le matérialise (source TEMPLATE)', async () => {
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', name: 'Arena', legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123',
      vatNumber: null, legalRepresentative: 'Cam', legalEmail: 'c@a.fr', legalPhone: null,
      address: '12 rue', city: 'Paris',
    } as any);
    prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-2' } as any);
    const id = await svc.resolveLegalRevision('club-1', 'CGV');
    expect(id).toBe('rev-2');
    const arg = (prismaMock.clubPageRevision.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.create.source).toBe('TEMPLATE');
    expect(arg.create.bodyMarkdown).toContain('Arena SAS');
  });

  it('CLUB_NOT_FOUND si le club n’existe plus au moment de matérialiser le repli', async () => {
    prismaMock.clubPage.findFirst.mockResolvedValue(null as any);
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(svc.resolveLegalRevision('club-x', 'CGV')).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('dédup par hash : même contenu → même clé unique passée à upsert (idempotent)', async () => {
    prismaMock.clubPage.findFirst.mockResolvedValue({ bodyMarkdown: '# Mes CGV', source: 'CUSTOM' } as any);
    prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-1' } as any);
    await svc.resolveLegalRevision('club-1', 'CGV');
    const arg1 = (prismaMock.clubPageRevision.upsert as jest.Mock).mock.calls[0][0];
    await svc.resolveLegalRevision('club-1', 'CGV');
    const arg2 = (prismaMock.clubPageRevision.upsert as jest.Mock).mock.calls[1][0];
    expect(arg1.where).toEqual(arg2.where);
  });
});

describe('ClubPageService.upsertPage — matérialisation de la révision (best-effort)', () => {
  it('publication d’une page LÉGALE → déclenche resolveLegalRevision en tâche de fond', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1', published: true } as any);
    prismaMock.clubPage.findFirst.mockResolvedValue({ bodyMarkdown: '# CGV', source: 'CUSTOM' } as any);
    prismaMock.clubPageRevision.upsert.mockResolvedValue({ id: 'rev-1' } as any);
    await svc.upsertPage('club-1', 'CGV', { bodyMarkdown: '# CGV', published: true }, 'user-1');
    await new Promise((r) => setImmediate(r)); // laisse le .catch() fire-and-forget se dérouler
    expect(prismaMock.clubPageRevision.upsert).toHaveBeenCalled();
  });

  it('page OFFRES (non légale) → ne déclenche jamais resolveLegalRevision', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1', published: true } as any);
    await svc.upsertPage('club-1', 'OFFRES', { bodyMarkdown: '# Offres', published: true });
    await new Promise((r) => setImmediate(r));
    expect(prismaMock.clubPageRevision.upsert).not.toHaveBeenCalled();
  });

  it('page non publiée → ne déclenche jamais resolveLegalRevision', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1', published: false } as any);
    await svc.upsertPage('club-1', 'CGV', { bodyMarkdown: '# CGV', published: false });
    await new Promise((r) => setImmediate(r));
    expect(prismaMock.clubPageRevision.upsert).not.toHaveBeenCalled();
  });

  it('un échec de resolveLegalRevision ne fait jamais échouer upsertPage', async () => {
    prismaMock.clubPage.upsert.mockResolvedValue({ id: 'p1', published: true } as any);
    prismaMock.clubPage.findFirst.mockRejectedValue(new Error('db down'));
    await expect(svc.upsertPage('club-1', 'CGV', { bodyMarkdown: '# CGV', published: true })).resolves.toMatchObject({ id: 'p1' });
  });
});
