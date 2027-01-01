import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { FftRankingService, FFT_ROWS_PER_CALL } from '../fftRanking.service';

const svc = new FftRankingService();
const imp = (over: object = {}) => ({
  id: 'imp1', month: '2026-08', sex: 'MALE', rowCount: 2, publishedAt: new Date('2026-08-04'),
  publishedOfficial: true, fftExportedAt: new Date('2026-08-07'), sourceLabel: 'x', importedAt: new Date(),
  completedAt: new Date(), importedByUserId: null, ...over,
}) as any;
const row = { rank: 1, lastName: 'MARTIN', firstName: 'Paul', rawName: 'MARTIN Paul', nationality: 'FRA', league: 'OCCITANIE', points: 10, evolution: '=', tournaments: 2 };

describe('lecture', () => {
  it('ne lit jamais les anciens fichiers aux rangs faux', async () => {
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(null);
    await svc.latestCompleted('MALE');
    await svc.completedFor('2026-11', 'MALE');
    for (const [arg] of prismaMock.fftRankingImport.findFirst.mock.calls) {
      expect(arg!.where).toMatchObject({
        completedAt: { not: null }, importedAt: { gte: new Date('2026-12-31T00:00:00Z') }, NOT: { sourceLabel: { contains: 'ancienne-source.example' } },
      });
    }
  });
});

describe('import', () => {
  it("remplace le mois × sexe et date la publication d'après le calendrier", async () => {
    prismaMock.fftRankingImport.create.mockResolvedValue(imp({ completedAt: null }));
    await svc.beginImport({ month: '2026-08', sex: 'MALE', total: 2, exportedAt: '2026-08-07', sourceLabel: 'x', byUserId: 'u' });
    expect(prismaMock.fftRankingImport.deleteMany).toHaveBeenCalledWith({ where: { month: '2026-08', sex: 'MALE' } });
    expect(prismaMock.fftRankingImport.create.mock.calls[0][0].data).toMatchObject({
      publishedAt: new Date('2026-08-04T00:00:00Z'), publishedOfficial: true,
    });
    expect(prismaMock.fftRankingImport.create.mock.calls[0][0].data).not.toHaveProperty('completedAt', expect.anything());
  });
  it('refuse un mois ou un total illisible', async () => {
    await expect(svc.beginImport({ month: '2026-8', sex: 'MALE', total: 2, exportedAt: null, sourceLabel: 'x', byUserId: null })).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.beginImport({ month: '2026-08', sex: 'MALE', total: 0, exportedAt: null, sourceLabel: 'x', byUserId: null })).rejects.toThrow('VALIDATION_ERROR');
  });
  it('refuse un paquet trop gros', async () => {
    prismaMock.fftRankingImport.findUnique.mockResolvedValue(imp({ completedAt: null }));
    await expect(svc.appendRows('imp1', Array(FFT_ROWS_PER_CALL + 1).fill(row))).rejects.toThrow('FFT_ROWS_TOO_MANY');
  });
  it("calcule le nom simplifié et vide celui d'un joueur anonyme", async () => {
    prismaMock.fftRankingImport.findUnique.mockResolvedValue(imp({ completedAt: null }));
    await svc.appendRows('imp1', [row, { ...row, rawName: 'Joueur anonyme', lastName: 'Joueur', firstName: 'anonyme' }]);
    const data = prismaMock.fftRankingEntry.createMany.mock.calls[0][0]!.data as any[];
    expect(data.map((d) => d.nameKey)).toEqual(['martin|paul', '']);
  });
  it("n'écrit rien dans un import déjà complet", async () => {
    prismaMock.fftRankingImport.findUnique.mockResolvedValue(imp());
    await expect(svc.appendRows('imp1', [row])).rejects.toThrow('FFT_IMPORT_COMPLETED');
  });
  it('refuse de clore un import dont le total ne tombe pas juste', async () => {
    prismaMock.fftRankingImport.findUnique.mockResolvedValue(imp({ completedAt: null }));
    prismaMock.fftRankingEntry.count.mockResolvedValue(1);
    await expect(svc.completeImport('imp1')).rejects.toThrow('FFT_IMPORT_TOTAL_MISMATCH');
    expect(prismaMock.fftRankingImport.update).not.toHaveBeenCalled();
  });
  it('clôt, puis purge au-delà de 12 mois', async () => {
    prismaMock.fftRankingImport.findUnique.mockResolvedValue(imp({ completedAt: null }));
    prismaMock.fftRankingEntry.count.mockResolvedValue(2);
    await svc.completeImport('imp1');
    expect(prismaMock.fftRankingImport.update).toHaveBeenCalled();
    expect(prismaMock.fftRankingImport.deleteMany).toHaveBeenCalledWith({ where: { month: { lt: '2025-08' } } });
  });
  it('un import incomplet n’est jamais lu', async () => {
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(null);
    await svc.latestCompleted('MALE');
    expect(prismaMock.fftRankingImport.findFirst.mock.calls[0][0]!.where).toMatchObject({ completedAt: { not: null } });
  });
});

describe('lien', () => {
  beforeEach(() => {
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(imp());
    prismaMock.user.findUnique.mockResolvedValue({ id: 'p', sex: 'MALE', firstName: 'Paul', lastName: 'Martin', fftLink: null, fftRejections: [] } as any);
  });
  it('un club ne remplace pas un lien posé par le joueur', async () => {
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue({ confirmedBy: 'PLAYER' } as any);
    await expect(svc.confirm('p', 'OCCITANIE', { userId: 'staff', source: 'CLUB' })).rejects.toThrow('FFT_LINK_OWNED_BY_PLAYER');
  });
  it('refuse de confirmer entre deux homonymes de la même ligue', async () => {
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue(null);
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([{ league: 'OCCITANIE' }, { league: 'OCCITANIE' }] as any);
    await expect(svc.confirm('p', 'OCCITANIE', { userId: 'p', source: 'PLAYER' })).rejects.toThrow('FFT_CANDIDATE_AMBIGUOUS');
  });
  it('confirme et efface un refus antérieur de la même ligne', async () => {
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue(null);
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([{ league: 'OCCITANIE' }] as any);
    await svc.confirm('p', 'OCCITANIE', { userId: 'p', source: 'PLAYER' });
    expect(prismaMock.fftPlayerLink.upsert.mock.calls[0][0].create).toMatchObject({
      userId: 'p', sex: 'MALE', nameKey: 'martin|paul', league: 'OCCITANIE', confirmedBy: 'PLAYER',
    });
    expect(prismaMock.fftCandidateRejection.deleteMany).toHaveBeenCalledWith({ where: { userId: 'p', nameKey: 'martin|paul', league: 'OCCITANIE' } });
  });
  it("« ce n'est pas moi » sur le lien actif le retire et le note refusé", async () => {
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue({ confirmedBy: 'CLUB', league: 'OCCITANIE', nameKey: 'martin|paul' } as any);
    await svc.reject('p', 'OCCITANIE', { userId: 'p', source: 'PLAYER' });
    expect(prismaMock.fftPlayerLink.delete).toHaveBeenCalledWith({ where: { userId: 'p' } });
    expect(prismaMock.fftCandidateRejection.upsert).toHaveBeenCalled();
  });
  it('le club ne défait pas un lien posé par le joueur', async () => {
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue({ confirmedBy: 'PLAYER', league: 'OCCITANIE', nameKey: 'martin|paul' } as any);
    await expect(svc.reject('p', 'OCCITANIE', { userId: 'staff', source: 'CLUB' })).rejects.toThrow('FFT_LINK_OWNED_BY_PLAYER');
    expect(prismaMock.fftPlayerLink.delete).not.toHaveBeenCalled();
  });
  it('sexe inconnu : pas de confirmation', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'p', sex: null, firstName: 'Paul', lastName: 'Martin' } as any);
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue(null);
    await expect(svc.confirm('p', 'OCCITANIE', { userId: 'p', source: 'PLAYER' })).rejects.toThrow('FFT_SEX_REQUIRED');
  });
});

describe('badgeFor', () => {
  it('rend le rang daté quand le lien est retrouvé', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'p', sex: 'MALE', firstName: 'Paul', lastName: 'Martin',
      fftLink: { sex: 'MALE', nameKey: 'martin|paul', league: 'OCCITANIE', confirmedBy: 'PLAYER' }, fftRejections: [] } as any);
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(imp());
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([{ rank: 42, lastName: 'MARTIN', firstName: 'Paul', nationality: 'FRA', league: 'OCCITANIE', tournaments: 5, evolution: '+3', nameKey: 'martin|paul' }] as any);
    expect(await svc.badgeFor('p')).toEqual({ rank: 42, league: 'OCCITANIE', tournaments: 5, evolution: '+3',
      month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07' });
  });
  it('rend null sans lien', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'p', sex: 'MALE', firstName: 'Paul', lastName: 'Martin', fftLink: null, fftRejections: [] } as any);
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(imp());
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([]);
    expect(await svc.badgeFor('p')).toBeNull();
  });
});

describe('trouver la fiche à l’inscription', () => {
  const line = (nameKey: string, rank: number, league = 'OCCITANIE') => ({
    rank, lastName: 'X', firstName: 'Y', nationality: 'FRA', league, tournaments: 3, evolution: '=', nameKey,
  });
  const player = (over: object = {}) => ({
    id: 'p', sex: 'MALE', firstName: 'Paul', lastName: 'Martin', fftLink: null, fftRejections: [],
    clubMemberships: [{ club: { region: 'Occitanie' } }], ...over,
  }) as any;
  beforeEach(() => {
    prismaMock.fftRankingImport.findFirst.mockResolvedValue(imp());
    prismaMock.user.findUnique.mockResolvedValue(player());
    prismaMock.fftPlayerLink.findUnique.mockResolvedValue(null);
  });

  it('nom unique dans la région du club : trouvé sans rien demander, mais pas affiché en public', async () => {
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([line('martin|paul', 40)] as any);
    expect((await svc.stateFor('p')).state).toMatchObject({ kind: 'LINKED', confirmedBy: 'AUTO', entry: { rank: 40 } });
    expect(await svc.badgeFor('p')).toBeNull();
  });
  it('nom introuvable : propose les noms proches, la région du joueur d’abord', async () => {
    prismaMock.fftRankingEntry.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      line('martin|paulin', 5, 'BRETAGNE'), line('martin|jacques', 1), line('martin lopez|paul', 900),
    ] as any);
    expect((await svc.stateFor('p')).state).toMatchObject({
      kind: 'CANDIDATES', near: true,
      candidates: [{ nameKey: 'martin lopez|paul', confirmable: true }, { nameKey: 'martin|paulin', confirmable: true }],
    });
  });
  it('ne repropose pas un nom proche déjà refusé', async () => {
    prismaMock.user.findUnique.mockResolvedValue(player({ fftRejections: [{ nameKey: 'martin lopez|paul', league: 'OCCITANIE' }] }));
    prismaMock.fftRankingEntry.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([line('martin lopez|paul', 900)] as any);
    expect((await svc.stateFor('p')).state.kind).toBe('NOT_FOUND');
  });
  it('confirme un nom proche, jamais la fiche de quelqu’un d’autre', async () => {
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([{ league: 'OCCITANIE' }] as any);
    const me = { userId: 'p', source: 'PLAYER' as const };
    await svc.confirm('p', 'OCCITANIE', me, 'martin lopez|paul');
    expect(prismaMock.fftPlayerLink.upsert.mock.calls[0][0].create).toMatchObject({ nameKey: 'martin lopez|paul' });
    await expect(svc.confirm('p', 'OCCITANIE', me, 'durand|luc')).rejects.toThrow('FFT_CANDIDATE_NOT_FOUND');
  });
});

describe('ranksFor — les rangs des joueurs d’un tournoi', () => {
  const user = (id: string, lastName: string, over: object = {}) => ({
    id, sex: 'MALE', firstName: 'Paul', lastName, fftLink: null, fftRejections: [], ...over,
  });
  const entry = (nameKey: string, rank: number, league = 'OCCITANIE') => ({
    rank, lastName: 'X', firstName: 'Paul', nationality: 'FRA', league, tournaments: 3, evolution: '=', nameKey,
  });
  beforeEach(() => { prismaMock.fftRankingImport.findFirst.mockResolvedValue(imp()); });

  it('distingue la fiche confirmée du rang trouvé par le nom, et se tait entre deux homonymes', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      user('lie', 'Martin', { fftLink: { sex: 'MALE', nameKey: 'martin|paul', league: 'OCCITANIE', confirmedBy: 'PLAYER' } }),
      user('nom', 'Durand'), user('double', 'Petit'), user('absent', 'Rien'),
    ] as any);
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([
      entry('martin|paul', 7982), entry('martin|paul', 50000, 'BRETAGNE'),
      entry('durand|paul', 35831), entry('petit|paul', 10), entry('petit|paul', 20, 'BRETAGNE'),
    ] as any);
    const out = await svc.ranksFor(['lie', 'nom', 'double', 'absent']);
    expect(out.get('lie')).toEqual({ rank: 7982, league: 'OCCITANIE', confirmed: true, month: '2026-08' });
    expect(out.get('nom')).toMatchObject({ rank: 35831, confirmed: false });
    expect(out.has('double')).toBe(false);
    expect(out.has('absent')).toBe(false);
  });

  it('« ce n’est pas moi » n’est jamais reproposé', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      user('u', 'Durand', { fftRejections: [{ nameKey: 'durand|paul', league: 'OCCITANIE' }] }),
    ] as any);
    prismaMock.fftRankingEntry.findMany.mockResolvedValue([entry('durand|paul', 35831)] as any);
    expect((await svc.ranksFor(['u'])).size).toBe(0);
  });

  it('padel seulement, et une panne ne bloque jamais l’inscription', async () => {
    expect((await svc.tournamentRanks('tennis', ['u'])).size).toBe(0);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    prismaMock.user.findMany.mockRejectedValue(new Error('panne'));
    expect((await svc.tournamentRanks('padel', ['u'])).size).toBe(0);
  });
});
