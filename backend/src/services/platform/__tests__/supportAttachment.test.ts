import fs from 'fs';
import sharp from 'sharp';
import {
  signAttachment, verifyAttachment, ATTACHMENT_NAME_RE, isPdf,
  attachmentExpiry, attachmentExpiryLabel, safeAttachmentLabel,
  saveSupportAttachments, signedAttachmentUrl, purgeSupportAttachments,
} from '../supportAttachment';

describe('signAttachment / verifyAttachment', () => {
  it('aller-retour : une signature valide vérifie', () => {
    const name = 'a'.repeat(32) + '.png';
    const sig = signAttachment(name);
    expect(verifyAttachment(name, sig)).toBe(true);
  });

  it('signature altérée → false', () => {
    const name = 'a'.repeat(32) + '.png';
    const sig = signAttachment(name);
    expect(verifyAttachment(name, sig.slice(0, -2) + 'aa')).toBe(false);
  });

  it('nom différent du nom signé → false', () => {
    const sig = signAttachment('a'.repeat(32) + '.png');
    expect(verifyAttachment('b'.repeat(32) + '.png', sig)).toBe(false);
  });

  it('nom ou signature vide → false', () => {
    expect(verifyAttachment('', 'x')).toBe(false);
    expect(verifyAttachment('a'.repeat(32) + '.png', '')).toBe(false);
  });
});

describe('ATTACHMENT_NAME_RE', () => {
  it('accepte un nom opaque valide', () => {
    expect(ATTACHMENT_NAME_RE.test('0123456789abcdef0123456789abcdef.png')).toBe(true);
    expect(ATTACHMENT_NAME_RE.test('0123456789abcdef0123456789abcdef.pdf')).toBe(true);
  });

  it('refuse la traversée de chemin et les extensions inconnues', () => {
    expect(ATTACHMENT_NAME_RE.test('../../../etc/passwd')).toBe(false);
    expect(ATTACHMENT_NAME_RE.test('..%2f..%2fetc%2fpasswd.png')).toBe(false);
    expect(ATTACHMENT_NAME_RE.test('0123456789abcdef0123456789abcdef.exe')).toBe(false);
    expect(ATTACHMENT_NAME_RE.test('0123456789abcdef0123456789abcdef')).toBe(false);
    expect(ATTACHMENT_NAME_RE.test('')).toBe(false);
  });
});

describe('isPdf', () => {
  it('reconnaît un PDF réel par ses magic bytes', () => {
    expect(isPdf(Buffer.from('%PDF-1.4\n...'))).toBe(true);
  });

  it('refuse un buffer qui ne commence pas par %PDF-', () => {
    expect(isPdf(Buffer.from('PNG déguisé'))).toBe(false);
    expect(isPdf(Buffer.alloc(0))).toBe(false);
  });
});

describe('attachmentExpiry / attachmentExpiryLabel', () => {
  it('expire 365 jours après le dépôt', () => {
    const uploadedAt = new Date('2026-08-05T10:00:00.000Z');
    expect(attachmentExpiry(uploadedAt).toISOString()).toBe('2027-08-05T10:00:00.000Z');
  });

  it('formate la date en français jj/mm/aaaa', () => {
    expect(attachmentExpiryLabel(new Date('2026-08-05T10:00:00.000Z'))).toBe('05/08/2027');
  });
});

describe('safeAttachmentLabel', () => {
  it('laisse passer un nom simple', () => {
    expect(safeAttachmentLabel('erreur-paiement.png')).toBe('erreur-paiement.png');
  });

  it('retire tout ce qui pourrait forger un lien markdown', () => {
    expect(safeAttachmentLabel('a](http://evil.example)b.png')).toBe('ahttpevil.exampleb.png');
  });

  it('tronque à 60 caractères', () => {
    expect(safeAttachmentLabel('x'.repeat(80)).length).toBe(60);
  });

  it('nom vide → repli "fichier"', () => {
    expect(safeAttachmentLabel('')).toBe('fichier');
  });
});

describe('signedAttachmentUrl', () => {
  it('construit une URL absolue avec signature', () => {
    const url = signedAttachmentUrl('0123456789abcdef0123456789abcdef.png');
    expect(url).toMatch(/^http:\/\/localhost:3001\/api\/support\/attachments\/0123456789abcdef0123456789abcdef\.png\?t=.+/);
  });
});

describe('saveSupportAttachments', () => {
  afterEach(() => jest.restoreAllMocks());

  it('réencode une image et renvoie une référence signée', async () => {
    const png = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 10, g: 200, b: 30 } } }).png().toBuffer();
    const writeSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);

    const refs = await saveSupportAttachments([{ buffer: png, originalname: 'capture.png' }]);

    expect(refs).toHaveLength(1);
    expect(refs[0].kind).toBe('image');
    expect(refs[0].label).toBe('capture.png');
    expect(refs[0].url).toMatch(/^http:\/\/localhost:3001\/api\/support\/attachments\/[0-9a-f]{32}\.png\?t=/);
    const written = writeSpy.mock.calls[0][1] as Buffer;
    expect((await sharp(written).metadata()).format).toBe('png');
  });

  it('accepte un PDF par ses magic bytes, sans y toucher', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj');
    const writeSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);

    const refs = await saveSupportAttachments([{ buffer: pdf, originalname: 'reglement.pdf' }]);

    expect(refs[0].kind).toBe('pdf');
    expect(refs[0].label).toBe('reglement.pdf');
    expect(refs[0].url).toContain('.pdf?t=');
    expect(writeSpy.mock.calls[0][1]).toBe(pdf);
  });

  it('ni image ni PDF → ATTACHMENT_TYPE_REJECTED', async () => {
    jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    await expect(saveSupportAttachments([{ buffer: Buffer.from('pas un fichier connu'), originalname: 'x.txt' }]))
      .rejects.toThrow('ATTACHMENT_TYPE_REJECTED');
  });

  it('un fichier invalide après un fichier valide efface le fichier déjà écrit (pas d’orphelin)', async () => {
    const png = await sharp({ create: { width: 50, height: 50, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
    jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);

    await expect(saveSupportAttachments([
      { buffer: png, originalname: 'ok.png' },
      { buffer: Buffer.from('pas un fichier connu'), originalname: 'x.txt' },
    ])).rejects.toThrow('ATTACHMENT_TYPE_REJECTED');

    expect(unlinkSpy).toHaveBeenCalledTimes(1);
  });

  it('liste vide → aucune écriture, aucune référence', async () => {
    const writeSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    expect(await saveSupportAttachments([])).toEqual([]);
    expect(writeSpy).not.toHaveBeenCalled();
  });
});

describe('purgeSupportAttachments', () => {
  afterEach(() => jest.restoreAllMocks());

  it('supprime les fichiers plus vieux que 365 jours, garde les autres', async () => {
    const now = new Date('2027-08-05T10:00:00.000Z');
    jest.spyOn(fs.promises, 'readdir').mockResolvedValue(['old.png', 'recent.pdf'] as never);
    jest.spyOn(fs.promises, 'stat').mockImplementation(async (p: unknown) => {
      const name = String(p).split(/[\\/]/).pop();
      const mtimeMs = name === 'old.png'
        ? new Date('2026-08-04T00:00:00.000Z').getTime()  // 366 j avant `now`
        : new Date('2026-08-06T00:00:00.000Z').getTime(); // 364 j avant `now`
      return { mtimeMs } as unknown as fs.Stats;
    });
    const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);

    const purged = await purgeSupportAttachments(now);

    expect(purged).toBe(1);
    expect(unlinkSpy).toHaveBeenCalledTimes(1);
    expect(String(unlinkSpy.mock.calls[0][0])).toMatch(/old\.png$/);
  });

  it('dossier vide → 0, aucun appel unlink', async () => {
    jest.spyOn(fs.promises, 'readdir').mockResolvedValue([] as never);
    const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
    expect(await purgeSupportAttachments(new Date())).toBe(0);
    expect(unlinkSpy).not.toHaveBeenCalled();
  });
});
