import { dayKey } from '@/lib/chat/messages';
import { ChatMessage } from './chatMessage';

/**
 * Au-delà de ce silence, deux messages du même auteur ne font plus une salve : ils se
 * rediront l'heure et reprendront l'avatar. Cinq minutes, la convention de toutes les
 * messageries — assez pour qu'une phrase coupée en trois reste un bloc, assez court pour que
 * « à ce soir » et la réponse d'une heure plus tard ne se collent pas.
 */
export const RUN_GAP_MS = 5 * 60 * 1000;

export type ChatRow =
  | { kind: 'day'; key: string; iso: string }
  | {
      kind: 'message';
      message: ChatMessage;
      mine: boolean;
      /** Première d'une salve : porte le nom, l'avatar et le coin coupé (la « queue »). */
      first: boolean;
      /** Dernière d'une salve : c'est elle qui ouvre l'espace avant la salve suivante. */
      last: boolean;
    };

/**
 * Découpe une liste de messages en RANGÉES à dessiner : séparateurs de jour + salves.
 *
 * PUR — aucune horloge, aucun DOM : le séparateur de jour porte l'ISO du message, c'est le
 * rendu qui le met en mots (`dayLabel`, qui a besoin de `now`).
 *
 * Une salve = des messages consécutifs du MÊME auteur, le MÊME jour, à moins de `RUN_GAP_MS`
 * l'un de l'autre. Un changement de jour coupe toujours, même à une minute d'intervalle :
 * sinon un message de 23 h 59 et sa réponse de 00 h 01 partageraient une heure affichée une
 * seule fois, sous un séparateur qui annonce le contraire.
 */
export function groupRuns(messages: ChatMessage[], viewerUserId: string): ChatRow[] {
  const rows: ChatRow[] = [];
  const ts = (m: ChatMessage) => new Date(m.createdAt).getTime();

  const continues = (i: number): boolean => {
    if (i <= 0 || i >= messages.length) return false;
    const prev = messages[i - 1];
    const m = messages[i];
    if (prev.authorId !== m.authorId) return false;
    if (dayKey(prev.createdAt) !== dayKey(m.createdAt)) return false;
    const gap = ts(m) - ts(prev);
    return gap >= 0 && gap < RUN_GAP_MS;
  };

  messages.forEach((message, i) => {
    if (i === 0 || dayKey(messages[i - 1].createdAt) !== dayKey(message.createdAt)) {
      rows.push({ kind: 'day', key: dayKey(message.createdAt), iso: message.createdAt });
    }
    rows.push({
      kind: 'message',
      message,
      mine: message.authorId === viewerUserId,
      first: !continues(i),
      last: !continues(i + 1),
    });
  });

  return rows;
}
