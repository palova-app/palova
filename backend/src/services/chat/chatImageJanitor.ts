import fs from 'fs';
import path from 'path';
import { prisma } from '../../db/prisma';
import { DM_DIR, GROUP_CHAT_DIR, OPEN_MATCH_CHAT_DIR } from '../../utils/uploads';

/**
 * Ramasse les photos de chat que plus aucun message ne référence.
 *
 * Les trois chats suppriment le fichier quand leur message est supprimé — mais c'est du
 * best-effort (`unlinkImage` avale ses erreurs), et surtout ça ne couvre PAS la suppression
 * en CASCADE : `OpenMatchMessage` part avec sa réservation, `DirectMessage` avec sa
 * conversation, `GroupChatMessage` avec son groupe. Les lignes disparaissent, les fichiers
 * restent — définitivement, puisque plus rien ne les nomme. C'est un problème de disque, et
 * surtout de RGPD : des photos personnelles conservées sans plus rien qui les justifie.
 *
 * ⚠️ Délai de grâce de 24 h : le fichier est écrit AVANT la ligne en base (cf.
 * `createImageMessage`). Sans ce délai, le balayage effacerait la photo d'un message en
 * cours d'envoi.
 * ⚠️ Vivant = référencé par un message NON supprimé. Le fichier d'une pierre tombale est
 * donc ramassé ici — c'est le rattrapage des unlink qui ont échoué.
 * ⚠️ Best-effort de bout en bout : un dossier illisible ou un fichier verrouillé ne doit
 * jamais interrompre le balayage des autres.
 */

const GRACE_MS = 24 * 60 * 60 * 1000;

export interface ChatImageJanitorReport {
  /** Fichiers examinés (hors délai de grâce). */
  scanned: number;
  deleted: number;
}

/** Une racine de stockage + comment savoir ce qui y est encore référencé. */
interface Scope {
  root: string;
  /** Noms de fichiers encore vivants sous ce dossier parent. */
  liveNames: (parentId: string) => Promise<Set<string>>;
}

/** `imageUrl` est stocké en `<parentId>/<fichier>` : on n'en garde que le nom de fichier. */
function baseNames(rows: { imageUrl: string | null }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (!r.imageUrl) continue;
    const name = r.imageUrl.split('/').pop();
    if (name) out.add(name);
  }
  return out;
}

const SCOPES: Scope[] = [
  {
    root: DM_DIR,
    liveNames: async (conversationId) => baseNames(await prisma.directMessage.findMany({
      where: { conversationId, deletedAt: null, imageUrl: { not: null } },
      select: { imageUrl: true },
    })),
  },
  {
    root: OPEN_MATCH_CHAT_DIR,
    liveNames: async (reservationId) => baseNames(await prisma.openMatchMessage.findMany({
      where: { reservationId, deletedAt: null, imageUrl: { not: null } },
      select: { imageUrl: true },
    })),
  },
  {
    root: GROUP_CHAT_DIR,
    liveNames: async (groupChatId) => baseNames(await prisma.groupChatMessage.findMany({
      where: { groupChatId, deletedAt: null, imageUrl: { not: null } },
      select: { imageUrl: true },
    })),
  },
];

async function sweepDir(scope: Scope, parentId: string, cutoff: number, report: ChatImageJanitorReport): Promise<void> {
  const dirPath = path.join(scope.root, parentId);
  const files: string[] = await fs.promises.readdir(dirPath);
  if (files.length === 0) return;

  // Une requête par dossier (une conversation, une partie, un groupe) plutôt qu'un chargement
  // global : le volume par dossier est minuscule, et le job tourne la nuit.
  const live = await scope.liveNames(parentId);

  for (const name of files) {
    const filePath = path.join(dirPath, name);
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.mtimeMs > cutoff) continue; // trop récent : peut-être un envoi en cours
      report.scanned++;
      if (live.has(name)) continue;
      await fs.promises.unlink(filePath);
      report.deleted++;
    } catch {
      // Fichier verrouillé, déjà parti, ou stat impossible : on passe au suivant.
    }
  }

  // Dossier devenu vide (conversation supprimée) : on le retire aussi, sans insister.
  try {
    const rest: string[] = await fs.promises.readdir(dirPath);
    if (rest.length === 0) await fs.promises.rmdir(dirPath);
  } catch { /* best-effort */ }
}

export async function purgeOrphanChatImages(now: Date): Promise<ChatImageJanitorReport> {
  const cutoff = now.getTime() - GRACE_MS;
  const report: ChatImageJanitorReport = { scanned: 0, deleted: 0 };

  for (const scope of SCOPES) {
    let entries: { name: string; isDirectory: () => boolean }[];
    try {
      entries = await fs.promises.readdir(scope.root, { withFileTypes: true }) as unknown as {
        name: string; isDirectory: () => boolean;
      }[];
    } catch {
      continue; // racine absente (environnement neuf) : rien à balayer
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        await sweepDir(scope, entry.name, cutoff, report);
      } catch {
        // Un dossier illisible ne doit pas emporter le balayage des autres.
      }
    }
  }
  return report;
}
