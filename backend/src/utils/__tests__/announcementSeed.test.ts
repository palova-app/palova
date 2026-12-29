import fs from 'fs';
import os from 'os';
import path from 'path';
import { escapeXml, relativeLuminance, darkenUntilLuminance, buildPosterSvg, writePosterFile, type PosterSpec } from '../announcementSeed';
import { OFF_PEAK_TITLE } from '../announcementSeed';
import { ANNOUNCEMENT_SEED_ITEMS, seedAnnouncements } from '../announcementSeed';

describe('escapeXml', () => {
  it('échappe les cinq caractères spéciaux XML', () => {
    expect(escapeXml('Soirée mix & match')).toBe('Soirée mix &amp; match');
    expect(escapeXml('<script>"a" & \'b\'</script>')).toBe('&lt;script&gt;&quot;a&quot; &amp; &apos;b&apos;&lt;/script&gt;');
  });

  it('laisse un texte sans caractère spécial inchangé', () => {
    expect(escapeXml('Open du club')).toBe('Open du club');
  });
});

describe('relativeLuminance / darkenUntilLuminance', () => {
  it('calcule la luminance WCAG (blanc = 1, noir = 0)', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
  });

  it('assombrit une teinte claire sous le seuil demandé', () => {
    for (const hex of ['#ef9f6a', '#ff7a4d', '#096aca', '#d6ff3f']) {
      const out = darkenUntilLuminance(hex, 0.16);
      expect(out).toMatch(/^#[0-9a-f]{6}$/i);
      expect(relativeLuminance(out)).toBeLessThanOrEqual(0.16 + 1e-6);
    }
  });

  it('une teinte déjà sombre reste inchangée', () => {
    expect(darkenUntilLuminance('#111111', 0.16)).toBe('#111111');
  });
});

describe('buildPosterSvg', () => {
  const base: PosterSpec = {
    format: 'A4', motif: 'bracket', baseColor: '#096aca',
    kicker: 'Tournoi', lignes: ['Open du club', 'Tableau de 16'], pied: 'P250 · 16 binômes',
  };

  it('pose des dimensions intrinsèques explicites (le kiosque en dépend pour le plein cadre)', () => {
    const svg = buildPosterSvg(base);
    expect(svg).toContain('width="1000"');
    expect(svg).toContain('height="1414"');
    expect(svg).toContain('viewBox="0 0 1000 1414"');
    expect(svg).toMatch(/<path d="M/); // motif 'bracket' du spec de base : vrai motif émis, pas juste le conteneur
  });

  it('la taille paysage a un autre gabarit', () => {
    const svg = buildPosterSvg({ ...base, format: 'paysage', motif: 'grid' });
    expect(svg).toContain('width="1600"');
    expect(svg).toContain('height="900"');
    expect(svg).toMatch(/<circle cx="\d/); // motif 'grid' : vrai motif émis, pas juste le conteneur
  });

  it('échappe le texte injecté (kicker, pied) — le titre (`lignes`) n’est plus rendu, voir buildPosterSvg', () => {
    const svg = buildPosterSvg({ ...base, kicker: 'Soirée & co', lignes: ['Mix & match'], pied: 'A & B' });
    expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    expect(svg).toContain('SOIRÉE &amp; CO');
    expect(svg).toContain('A &amp; B');
    expect(svg).not.toContain('Mix'); // confirme que le titre n'est plus gravé dans l'affiche
  });

  it('ne place aucun texte dans le quart bas (le voile du kiosque l’assombrit)', () => {
    const svg = buildPosterSvg({ ...base, date: { jour: '8', mois: 'août' } });
    const ys = [...svg.matchAll(/y="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(ys.length).toBeGreaterThan(0);
    for (const y of ys) expect(y).toBeLessThan(1414 * 0.75);
  });

  it('n’émet le bloc date que si `date` est fourni', () => {
    expect(buildPosterSvg(base)).not.toContain('font-family="Consolas,Menlo,monospace"');
    expect(buildPosterSvg({ ...base, date: { jour: '8', mois: 'août' } })).toContain('font-family="Consolas,Menlo,monospace"');
  });
});

describe('writePosterFile', () => {
  it('écrit un vrai fichier dans le dossier fourni et renvoie le chemin public', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    const spec: PosterSpec = {
      format: 'A4', motif: 'bracket', baseColor: '#096aca', kicker: 'Tournoi', lignes: ['Open du club'],
    };
    const publicPath = writePosterFile(dir, 'demo-test-0.svg', spec);
    expect(publicPath).toBe('/uploads/announcements/demo-test-0.svg');
    const written = fs.readFileSync(path.join(dir, 'demo-test-0.svg'), 'utf8');
    expect(written).toBe(buildPosterSvg(spec)); // le chemin d'écriture ne doit ni tronquer ni muter la chaîne
  });
});

// Miroir MINIMAL de frontend/lib/club/announcementCover.ts `treatmentFor` — le backend ne peut pas
// importer le frontend. Ce test garde LA DONNÉE (le jeu de 6) ; c'est
// frontend/__tests__/lib/club/announcementCover.test.ts qui garde LA RÈGLE.
type Treatment = 'cover' | 'poster' | 'ticket';
function treatmentFor(a: { kind: string; hasImage: boolean; eventAtDays?: number; validUntilDays?: number }): Treatment {
  if (a.hasImage) return 'poster';
  const hasStubDate = a.eventAtDays !== undefined || (a.kind === 'OFFER' && a.validUntilDays !== undefined);
  if ((a.kind === 'OFFER' || a.kind === 'EVENT') && hasStubDate) return 'ticket';
  return 'cover';
}

describe('ANNOUNCEMENT_SEED_ITEMS', () => {
  it('couvre 6 apparences : 2 posters, 2 billets, 2 couvertures de motifs distincts', () => {
    const treatments = ANNOUNCEMENT_SEED_ITEMS.map((it) => treatmentFor({
      kind: it.kind, hasImage: Boolean(it.poster), eventAtDays: it.eventAtDays, validUntilDays: it.validUntilDays,
    }));
    expect(treatments.filter((t) => t === 'poster')).toHaveLength(2);
    expect(treatments.filter((t) => t === 'ticket')).toHaveLength(2);
    expect(treatments.filter((t) => t === 'cover')).toHaveLength(2);
  });

  it('les deux posters utilisent chacun un motif différent (bracket, grid)', () => {
    const posterMotifs = ANNOUNCEMENT_SEED_ITEMS.filter((it) => it.poster).map((it) => it.kind);
    expect(posterMotifs.sort()).toEqual(['EVENT', 'TOURNAMENT']);
  });

  it('un seul item est pinned (le poster tournoi, en tête)', () => {
    expect(ANNOUNCEMENT_SEED_ITEMS.filter((it) => it.pinned)).toHaveLength(1);
    expect(ANNOUNCEMENT_SEED_ITEMS[0].pinned).toBe(true);
  });
});

describe('seedAnnouncements', () => {
  function fakePrisma() {
    return { announcement: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), create: jest.fn().mockResolvedValue({ id: 'x' }) } };
  }

  it('efface puis recrée les 6 annonces du club, avec un sortOrder 0..5 strictement croissant', async () => {
    const prisma = fakePrisma();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    const count = await seedAnnouncements(prisma as any, { id: 'club-1', slug: 'demo', accentColor: '#096aca' }, dir);
    expect(count).toBe(6);
    expect(prisma.announcement.deleteMany).toHaveBeenCalledWith({ where: { clubId: 'club-1', title: { in: expect.any(Array) } } });
    expect(prisma.announcement.create).toHaveBeenCalledTimes(6);
    const sortOrders = prisma.announcement.create.mock.calls.map((c: any) => c[0].data.sortOrder);
    expect(sortOrders).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('pose un linkUrl http(s) sûr sur chaque item qui en porte un', async () => {
    const prisma = fakePrisma();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    await seedAnnouncements(prisma as any, { id: 'club-1', slug: 'demo', accentColor: '#096aca' }, dir);
    const links = prisma.announcement.create.mock.calls.map((c: any) => c[0].data.linkUrl).filter(Boolean);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(/^https?:\/\//);
  });

  it('écrit un fichier réel pour chaque item qui porte un poster', async () => {
    const prisma = fakePrisma();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    await seedAnnouncements(prisma as any, { id: 'club-1', slug: 'demo', accentColor: '#096aca' }, dir);
    const imageUrls = prisma.announcement.create.mock.calls.map((c: any) => c[0].data.imageUrl).filter(Boolean);
    expect(imageUrls).toHaveLength(2);
    for (const url of imageUrls) expect(fs.existsSync(path.join(dir, path.basename(url)))).toBe(true);
  });

  it('le contenu d\'un item précis (avec lien, avec eventAt) est fidèlement transmis à create()', async () => {
    const prisma = fakePrisma();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    await seedAnnouncements(prisma as any, { id: 'club-1', slug: 'demo', accentColor: '#096aca' }, dir);
    const call = prisma.announcement.create.mock.calls[3][0].data;
    expect(call).toMatchObject({
      title: ANNOUNCEMENT_SEED_ITEMS[3].title,
      body: ANNOUNCEMENT_SEED_ITEMS[3].body,
      kind: 'EVENT',
      linkUrl: expect.stringMatching(/\/events$/),
      imageUrl: null,
    });
    expect(call.eventAt).toBeInstanceOf(Date);
    expect(call.validUntil).toBeNull();
  });
});

describe('seedAnnouncements — ce que le rejeu de nuit ne doit pas casser', () => {
  const fake = () => ({ announcement: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), create: jest.fn().mockResolvedValue({ id: 'x' }) } });

  it('n’efface QUE les annonces du décor, jamais les affiches posées pour une démo', async () => {
    // ⚠️ Le `deleteMany` sur tout le club emportait chaque nuit les affiches de Club Exemple.
    const prisma = fake();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    await seedAnnouncements(prisma as any, { id: 'c', slug: 'demo', accentColor: '#096aca' }, dir);
    const titles: string[] = prisma.announcement.deleteMany.mock.calls[0][0].where.title.in;
    expect(titles).toContain(OFF_PEAK_TITLE);
    expect(titles).toContain('Les créneaux du matin à −20 %');
    expect(titles).not.toContain('Découvrez les futurs espaces du Club Exemple Club');
  });

  it('l’annonce des heures creuses cite les prix DU club', async () => {
    const prisma = fake();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-announcements-'));
    await seedAnnouncements(prisma as any, { id: 'c', slug: 'demo', accentColor: '#096aca', price: 44, offPeakPrice: 36 }, dir);
    const off = prisma.announcement.create.mock.calls.map((c: any) => c[0].data).find((d: any) => d.title === OFF_PEAK_TITLE);
    expect(off.body).toContain('44 €');
    expect(off.body).toContain('36 €');
    expect(off.body).not.toContain('25 €');
  });
});
