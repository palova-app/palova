import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DateTime } from 'luxon';
import { reencodeImage } from '../../utils/imagePipeline';
import { SUPPORT_DIR, randomFileName } from '../../utils/uploads';
import { apiPublicUrl } from '../../email/links';

// Secret dédié si présent, sinon repli JWT_SECRET (dev) — même patron que unsubscribeToken.ts.
const secret = () => process.env.SUPPORT_ATTACHMENT_SECRET || process.env.JWT_SECRET || '';

export function signAttachment(name: string): string {
  return crypto.createHmac('sha256', secret()).update(name).digest('base64url');
}

/** Comparaison en temps constant — même garde que verifyUnsubscribeToken. */
export function verifyAttachment(name: string, sig: string): boolean {
  if (!name || !sig) return false;
  const expected = signAttachment(name);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Nom de fichier opaque : 32 hex (randomFileName sur 16 octets) + une extension connue.
// Aucune barre oblique possible dans ce format → la traversée de chemin est impossible
// PAR CONSTRUCTION, pas par assainissement. Ne jamais remplacer par un path.normalize défensif.
export const ATTACHMENT_NAME_RE = /^[0-9a-f]{32}\.(jpg|png|webp|pdf)$/;

const PDF_MAGIC = Buffer.from('%PDF-');

// Le mimetype déclaré par le CLIENT n'est jamais source de vérité : on lit les octets,
// même patron que reencodeImage côté image (sharp détecte le format réel).
export function isPdf(buffer: Buffer): boolean {
  return buffer.length >= PDF_MAGIC.length && buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
}

export const ATTACHMENT_RETENTION_DAYS = 365;

export function attachmentExpiry(uploadedAt: Date): Date {
  return new Date(uploadedAt.getTime() + ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** Date de péremption lisible, posée dans l'issue GitHub — un lien mort s'explique tout seul. */
export function attachmentExpiryLabel(uploadedAt: Date): string {
  return DateTime.fromJSDate(attachmentExpiry(uploadedAt)).setLocale('fr').toFormat('dd/LL/yyyy');
}

// Un nom de fichier ne doit JAMAIS pouvoir forger un lien markdown dans une issue — même
// raison que la citation `> ` déjà appliquée au message (support.service.ts).
export function safeAttachmentLabel(originalName: string): string {
  const cleaned = (originalName || '').replace(/[^A-Za-z0-9 ._-]/g, '').trim();
  const safe = cleaned || 'fichier';
  return safe.length > 60 ? safe.slice(0, 60) : safe;
}

export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export interface AttachmentRef { url: string; kind: 'image' | 'pdf'; label: string }

export function signedAttachmentUrl(name: string): string {
  return apiPublicUrl(`/api/support/attachments/${name}?t=${signAttachment(name)}`);
}

/**
 * Traite les fichiers reçus en multipart : vérifie chaque PDF par magic bytes, réencode
 * chaque image (reencodeImage — jamais le mimetype déclaré par le client), écrit chaque
 * fichier sous un nom opaque dans SUPPORT_DIR. Si un fichier n'est ni un PDF ni une image
 * reconnue, lève ATTACHMENT_TYPE_REJECTED et efface les fichiers déjà écrits dans ce lot
 * (pas de fichier orphelin — même patron que createImageMessage côté messagerie).
 */
export async function saveSupportAttachments(
  files: { buffer: Buffer; originalname: string }[],
): Promise<AttachmentRef[]> {
  const refs: AttachmentRef[] = [];
  const written: string[] = [];
  try {
    for (const file of files) {
      if (isPdf(file.buffer)) {
        const name = randomFileName('pdf');
        await fs.promises.writeFile(path.join(SUPPORT_DIR, name), file.buffer);
        written.push(name);
        refs.push({ url: signedAttachmentUrl(name), kind: 'pdf', label: safeAttachmentLabel(file.originalname) });
        continue;
      }
      let processed;
      try { processed = await reencodeImage(file.buffer); }
      catch { throw new Error('ATTACHMENT_TYPE_REJECTED'); }
      const name = randomFileName(processed.ext);
      await fs.promises.writeFile(path.join(SUPPORT_DIR, name), processed.buffer);
      written.push(name);
      refs.push({ url: signedAttachmentUrl(name), kind: 'image', label: safeAttachmentLabel(file.originalname) });
    }
  } catch (err) {
    await Promise.all(written.map((n) => fs.promises.unlink(path.join(SUPPORT_DIR, n)).catch(() => {})));
    throw err;
  }
  return refs;
}

/** Balaie SUPPORT_DIR et supprime les fichiers plus vieux que ATTACHMENT_RETENTION_DAYS. */
export async function purgeSupportAttachments(now: Date): Promise<number> {
  const cutoff = now.getTime() - ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const names = await fs.promises.readdir(SUPPORT_DIR);
  let purged = 0;
  for (const name of names) {
    const filePath = path.join(SUPPORT_DIR, name);
    const stat = await fs.promises.stat(filePath);
    if (stat.mtimeMs < cutoff) {
      await fs.promises.unlink(filePath);
      purged++;
    }
  }
  return purged;
}
