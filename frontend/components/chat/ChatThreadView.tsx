'use client';
import { Fragment, ReactNode, useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { threadWash } from '@/lib/chat/chatTheme';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ActionMenu, ActionMenuItem } from '@/components/ui/ActionMenu';
import { ReportDialog } from '@/components/moderation/ReportDialog';
import { chatErrorLabel } from '@/lib/chat/chatErrors';
import { dayLabel, isReadByOther } from '@/lib/chat/messages';
import { ReportReason, DmReaction } from '@/lib/api';
import { ChatMessage } from '@/lib/chat/chatMessage';
import { groupRuns } from '@/lib/chat/chatGrouping';
import { ChatBubble } from './ChatBubble';

/** Ce que le LECTEUR a le droit de faire sur UN message — chaque fil a ses propres règles. */
export interface ChatPermissions {
  edit?: boolean;
  remove?: boolean;
  report?: boolean;
  react?: boolean;
}

const MAX_EDIT_LEN = 2000;

/**
 * LE rendu d'un fil de discussion — le seul. Messagerie privée, chat de partie ouverte et
 * groupe d'épreuve le montent tous les trois : ils gardent leur chargement, leur flux SSE et
 * leurs appels d'API (qui diffèrent réellement) et ne délèguent que le DESSIN.
 *
 * ⚠️ Avant lui, le même objet était dessiné TROIS fois : le groupe d'épreuve n'avait ni bulle
 * ni heure, le chat de partie pas de séparateur de jour, et les trois portaient sous chaque
 * message deux à quatre liens de texte. Même famille de piège que les « DEUX grilles
 * jumelles » — ne pas refabriquer une seconde liste de messages.
 *
 * ⚠️ Ce composant rend la LISTE, jamais le pied : bandeau de fil fermé, message d'erreur et
 * composeur restent chez l'hôte, qui seul connaît son propre verrou d'écriture.
 */
export function ChatThreadView({
  messages, viewerUserId, timezone, showAuthorName = false, otherLastReadAt,
  can, onSaveEdit, onDelete, onReport, onToggleReaction,
  empty, hasMore, onLoadMore, typingLabel,
}: {
  messages: ChatMessage[];
  viewerUserId: string;
  /** Fuseau du club (chat de partie). Absent : heure locale du lecteur. */
  timezone?: string;
  /** Vrai dans un fil à plusieurs : le nom coiffe la première bulle de chaque salve. */
  showAuthorName?: boolean;
  /** Curseur de lecture d'en face → ✓/✓✓. `undefined` = ce fil n'a pas d'accusés de lecture. */
  otherLastReadAt?: string | null;
  can?: (m: ChatMessage, mine: boolean) => ChatPermissions;
  onSaveEdit?: (m: ChatMessage, body: string) => Promise<void>;
  onDelete?: (m: ChatMessage) => Promise<void>;
  onReport?: (m: ChatMessage, reason: ReportReason, detail: string | null) => Promise<void>;
  onToggleReaction?: (m: ChatMessage, emoji: string) => Promise<void> | void;
  empty?: ReactNode;
  hasMore?: boolean;
  onLoadMore?: () => void;
  typingLabel?: string | null;
}) {
  const { th } = useTheme();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState<Date | null>(null); // horloge posée en effet — jamais au rendu
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ChatMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [lightbox, setLightbox] = useState<ChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => { setNow(new Date()); }, []);
  useEffect(() => { listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight }); }, [messages, typingLabel]);

  const rows = groupRuns(messages, viewerUserId);

  const startEdit = (m: ChatMessage) => { setEditingId(m.id); setEditDraft(m.body); setEditError(null); };
  const cancelEdit = () => { setEditingId(null); setEditError(null); };
  const saveEdit = async (m: ChatMessage) => {
    const body = editDraft.trim();
    if (!body || !onSaveEdit) return;
    setEditBusy(true); setEditError(null);
    try { await onSaveEdit(m, body); setEditingId(null); }
    catch (err) { setEditError(chatErrorLabel(err, 'Échec de la modification, réessayez.')); }
    finally { setEditBusy(false); }
  };

  const menuItems = (m: ChatMessage, p: ChatPermissions): ActionMenuItem[] => {
    const items: ActionMenuItem[] = [];
    if (p.react) items.push({ label: 'Réagir', onClick: () => setReactFor(m.id) });
    if (p.edit) items.push({ label: 'Modifier', onClick: () => startEdit(m) });
    if (p.remove) items.push({ label: 'Supprimer', tone: 'danger', onClick: () => setPendingDelete(m) });
    if (p.report) items.push({ label: 'Signaler', onClick: () => setReportTarget(m) });
    return items;
  };

  const permissionsOf = (m: ChatMessage, mine: boolean): ChatPermissions =>
    m.deleted ? {} : (can?.(m, mine) ?? {});

  return (
    <>
      <div ref={listRef}
        style={{
          overflowY: 'auto', padding: '10px 14px 14px', display: 'flex', flexDirection: 'column',
          flex: 1, minHeight: 0,
          // Le lavis sur lequel les bulles se détachent — il ne se pose pas du même côté de
          // jour et de nuit, cf. `threadWash`.
          background: threadWash(th),
          ...(messages.length === 0 ? { justifyContent: 'center' } : {}),
        }}>
        {hasMore && onLoadMore && (
          <button type="button" disabled={loadingMore}
            onClick={async () => { setLoadingMore(true); try { await onLoadMore(); } finally { setLoadingMore(false); } }}
            style={{ alignSelf: 'center', border: `1px solid ${th.line}`, background: th.surface, color: th.textMute,
              borderRadius: 999, padding: '5px 14px', fontFamily: th.fontUI, fontSize: 12.5, cursor: 'pointer', marginBottom: 6 }}>
            {loadingMore ? 'Chargement…' : 'Messages précédents'}
          </button>
        )}

        {messages.length === 0 ? (empty ?? null) : rows.map((row) => {
          if (row.kind === 'day') {
            return now ? (
              <div key={`day-${row.key}`} style={{ alignSelf: 'center', fontFamily: th.fontUI, fontSize: 11.5,
                color: th.textMute, background: th.surface, borderRadius: 999, padding: '3px 12px', margin: '10px 0 2px' }}>
                {dayLabel(row.iso, now)}
              </div>
            ) : null;
          }
          const { message: m, mine, first } = row;
          const p = permissionsOf(m, mine);
          if (editingId === m.id) {
            return (
              <div key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '76%', minWidth: 240, marginTop: 8 }}>
                <textarea value={editDraft} rows={2} autoFocus aria-label="Modifier le message"
                  onChange={(e) => setEditDraft(e.target.value.slice(0, MAX_EDIT_LEN))}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') cancelEdit();
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(m); }
                  }}
                  style={{ width: '100%', border: `1px solid ${th.line}`, borderRadius: 14, padding: '8px 12px',
                    resize: 'vertical', fontFamily: th.fontUI, fontSize: 14, background: th.surface, color: th.text }} />
                {editError && <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.danger, marginTop: 3 }}>{editError}</div>}
                <div style={{ display: 'flex', gap: 12, marginTop: 3, justifyContent: 'flex-end' }}>
                  <button type="button" onClick={cancelEdit} disabled={editBusy}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint, fontFamily: th.fontUI, fontSize: 11.5, padding: 0 }}>
                    Annuler
                  </button>
                  <button type="button" onClick={() => saveEdit(m)} disabled={editBusy || !editDraft.trim()}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontFamily: th.fontUI, fontWeight: 700, fontSize: 11.5, padding: 0 }}>
                    {editBusy ? '…' : 'Enregistrer'}
                  </button>
                </div>
              </div>
            );
          }
          return (
            <Fragment key={m.id}>
              <ChatBubble
                message={m} mine={mine} first={first} showAuthorName={showAuthorName} timezone={timezone}
                read={otherLastReadAt === undefined ? null : isReadByOther(m.createdAt, otherLastReadAt)}
                hasMenu={menuItems(m, p).length > 0}
                quickOpen={reactFor === m.id}
                onOpenMenu={() => setMenuFor(m)}
                onOpenImage={() => setLightbox(m)}
                onPickReaction={(emoji) => { setReactFor(null); onToggleReaction?.(m, emoji); }}
                onToggleReaction={(r: DmReaction) => onToggleReaction?.(m, r.emoji)}
              />
            </Fragment>
          );
        })}

        {typingLabel && (
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, fontStyle: 'italic', marginTop: 6 }}>
            {typingLabel}
          </div>
        )}
      </div>

      {menuFor && (
        <ActionMenu
          label={`Actions — message de ${menuFor.authorName}`}
          items={menuItems(menuFor, permissionsOf(menuFor, menuFor.authorId === viewerUserId))}
          onClose={() => setMenuFor(null)}
        />
      )}
      {pendingDelete && (
        <ConfirmDialog
          title="Supprimer le message"
          message="Ce message sera retiré de la discussion."
          confirmLabel="Supprimer" cancelLabel="Annuler"
          onConfirm={async () => { const m = pendingDelete; setPendingDelete(null); await onDelete?.(m); }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      {reportTarget && (
        <ReportDialog
          onCancel={() => setReportTarget(null)}
          onSubmit={async (reason, detail) => { await onReport?.(reportTarget, reason, detail || null); }}
        />
      )}
      {lightbox?.imageSrc && (
        <div role="dialog" aria-label="Photo" onClick={() => setLightbox(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.8)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, cursor: 'zoom-out' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox.imageSrc} alt={`Photo de ${lightbox.authorName}`} style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 12 }} />
        </div>
      )}
    </>
  );
}
