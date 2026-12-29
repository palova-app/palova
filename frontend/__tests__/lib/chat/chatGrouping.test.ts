import { groupRuns, ChatRow, RUN_GAP_MS } from '@/lib/chat/chatGrouping';
import { ChatMessage } from '@/lib/chat/chatMessage';

// Dates posées en heure LOCALE : `dayKey` (partagé avec le séparateur de jour) l'est aussi.
const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).toISOString();

function M(id: string, authorId: string, createdAt: string): ChatMessage {
  return {
    id, authorId, authorName: authorId, firstName: authorId, lastName: '', avatarUrl: null,
    body: id, imageSrc: null, createdAt, deleted: false, edited: false, reactions: [],
  };
}

const msgs = (rows: ChatRow[]) => rows.filter((r): r is Extract<ChatRow, { kind: 'message' }> => r.kind === 'message');
const days = (rows: ChatRow[]) => rows.filter((r) => r.kind === 'day');

it('deux messages du même auteur à une minute d’intervalle font UNE salve', () => {
  const rows = msgs(groupRuns([M('a', 'u2', at(2026, 7, 4, 10, 0)), M('b', 'u2', at(2026, 7, 4, 10, 1))], 'u1'));
  expect(rows.map((r) => [r.first, r.last])).toEqual([[true, false], [false, true]]);
});

it('au-delà du silence de salve, le second message repart en tête de salve', () => {
  const start = at(2026, 7, 4, 10, 0);
  const later = new Date(new Date(start).getTime() + RUN_GAP_MS + 1000).toISOString();
  const rows = msgs(groupRuns([M('a', 'u2', start), M('b', 'u2', later)], 'u1'));
  expect(rows.map((r) => [r.first, r.last])).toEqual([[true, true], [true, true]]);
});

it('un changement d’auteur coupe la salve, même à la seconde', () => {
  const rows = msgs(groupRuns([
    M('a', 'u2', at(2026, 7, 4, 10, 0)),
    M('b', 'u3', at(2026, 7, 4, 10, 0)),
    M('c', 'u2', at(2026, 7, 4, 10, 0)),
  ], 'u1'));
  expect(rows.every((r) => r.first && r.last)).toBe(true);
});

it('un changement de JOUR coupe la salve même à une minute d’intervalle', () => {
  // 23h59 et 00h01 : une salve leur ferait partager une heure affichée une seule fois, sous
  // un séparateur qui annonce le contraire.
  const rows = groupRuns([M('a', 'u2', at(2026, 7, 4, 23, 59)), M('b', 'u2', at(2026, 7, 5, 0, 1))], 'u1');
  expect(days(rows)).toHaveLength(2);
  expect(msgs(rows).map((r) => r.first)).toEqual([true, true]);
});

it('pose un séparateur par jour, toujours AVANT le premier message du jour', () => {
  const rows = groupRuns([
    M('a', 'u2', at(2026, 7, 4, 10, 0)),
    M('b', 'u2', at(2026, 7, 4, 10, 1)),
    M('c', 'u2', at(2026, 7, 6, 9, 0)),
  ], 'u1');
  expect(rows.map((r) => r.kind)).toEqual(['day', 'message', 'message', 'day', 'message']);
  expect(days(rows)).toHaveLength(2);
});

it('marque « mine » les messages du lecteur, et eux seuls', () => {
  const rows = msgs(groupRuns([M('a', 'u1', at(2026, 7, 4, 10, 0)), M('b', 'u2', at(2026, 7, 4, 10, 0))], 'u1'));
  expect(rows.map((r) => r.mine)).toEqual([true, false]);
});

it('un message isolé est à la fois première et dernière bulle de sa salve', () => {
  const rows = msgs(groupRuns([M('a', 'u2', at(2026, 7, 4, 10, 0))], 'u1'));
  expect(rows[0]).toMatchObject({ first: true, last: true });
});

it('un fil vide ne rend aucune rangée', () => {
  expect(groupRuns([], 'u1')).toEqual([]);
});
