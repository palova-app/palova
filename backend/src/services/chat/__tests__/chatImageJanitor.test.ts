import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

jest.mock('fs', () => ({
  promises: {
    readdir: jest.fn(),
    stat: jest.fn(),
    unlink: jest.fn().mockResolvedValue(undefined),
    rmdir: jest.fn().mockResolvedValue(undefined),
  },
}));

import fs from 'fs';
import { purgeOrphanChatImages } from '../chatImageJanitor';

const NOW = new Date('2026-08-17T04:45:00Z');
const VIEUX = { mtimeMs: NOW.getTime() - 72 * 3600e3 };
const FRAIS = { mtimeMs: NOW.getTime() - 60e3 }; // 1 min : upload peut-être en cours

const readdir = fs.promises.readdir as jest.Mock;
const stat = fs.promises.stat as jest.Mock;
const unlink = fs.promises.unlink as jest.Mock;

/** readdir renvoie les dossiers du 1er niveau puis les fichiers de chacun. */
function primeDirs(tree: Record<string, string[]>) {
  readdir.mockImplementation(async (dir: string, opts?: unknown) => {
    const key = Object.keys(tree).find((k) => String(dir).endsWith(k));
    if (opts) {
      // 1er niveau : les sous-dossiers, en Dirent
      return Object.keys(tree).map((name) => ({ name, isDirectory: () => true }));
    }
    return key ? tree[key] : [];
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  stat.mockResolvedValue(VIEUX);
  unlink.mockResolvedValue(undefined);
  prismaMock.directMessage.findMany.mockResolvedValue([] as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);
  prismaMock.groupChatMessage.findMany.mockResolvedValue([] as any);
});

describe('purgeOrphanChatImages', () => {
  it('supprime un fichier que plus aucun message ne référence', async () => {
    primeDirs({ 'conv-1': ['orphelin.jpg'] });

    const report = await purgeOrphanChatImages(NOW);

    expect(unlink).toHaveBeenCalledWith(expect.stringContaining('orphelin.jpg'));
    expect(report.deleted).toBeGreaterThan(0);
  });

  it('épargne un fichier encore référencé par un message vivant', async () => {
    primeDirs({ 'conv-1': ['garde.jpg'] });
    prismaMock.directMessage.findMany.mockResolvedValue([{ imageUrl: 'conv-1/garde.jpg' }] as any);

    await purgeOrphanChatImages(NOW);

    // Assertion ancrée sur LA racine DM : le faux readdir sert le même arbre aux trois
    // racines, et sous les deux autres ce fichier est bel et bien orphelin.
    const dmUnlinks = unlink.mock.calls.map((c) => String(c[0])).filter((p) => p.includes('dm'));
    expect(dmUnlinks).toEqual([]);
  });

  // ⚠️ Le fichier est écrit sur le disque AVANT la ligne en base : sans délai de grâce, le
  // balayage nocturne effacerait la photo d'un message en train d'être posté.
  it('épargne un fichier récent, même orphelin (upload peut-être en cours)', async () => {
    primeDirs({ 'conv-1': ['tout-frais.jpg'] });
    stat.mockResolvedValue(FRAIS);

    const report = await purgeOrphanChatImages(NOW);

    expect(unlink).not.toHaveBeenCalled();
    expect(report.deleted).toBe(0);
  });

  // Un message supprimé a déjà vu son fichier unlinké — mais l'unlink est best-effort et
  // peut avoir échoué. Le fichier d'une pierre tombale doit donc être ramassé ici.
  it('ramasse le fichier d’un message SUPPRIMÉ dont l’unlink avait échoué', async () => {
    primeDirs({ 'conv-1': ['reste.jpg'] });
    // Le service ne demande QUE les messages vivants : la pierre tombale n'en fait pas partie.
    prismaMock.directMessage.findMany.mockResolvedValue([] as any);

    await purgeOrphanChatImages(NOW);

    expect(prismaMock.directMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
    expect(unlink).toHaveBeenCalledWith(expect.stringContaining('reste.jpg'));
  });

  it('balaie les TROIS répertoires de chat', async () => {
    primeDirs({ 'parent-1': ['x.jpg'] });

    await purgeOrphanChatImages(NOW);

    // Un modèle interrogé par racine : DM, partie ouverte, groupe de discussion.
    expect(prismaMock.directMessage.findMany).toHaveBeenCalled();
    expect(prismaMock.openMatchMessage.findMany).toHaveBeenCalled();
    expect(prismaMock.groupChatMessage.findMany).toHaveBeenCalled();
  });

  it('un dossier en erreur n’arrête pas le balayage', async () => {
    primeDirs({ 'conv-1': ['a.jpg'] });
    unlink.mockRejectedValueOnce(new Error('EBUSY'));

    await expect(purgeOrphanChatImages(NOW)).resolves.toEqual(
      expect.objectContaining({ deleted: expect.any(Number) }),
    );
  });

  it('un répertoire racine absent ne fait pas échouer le job', async () => {
    readdir.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    await expect(purgeOrphanChatImages(NOW)).resolves.toEqual({ scanned: 0, deleted: 0 });
  });
});
