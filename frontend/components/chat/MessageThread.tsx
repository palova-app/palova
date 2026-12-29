'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, conversationStreamUrl, dmImageUrl, DmMessage, DmMeta, DmUserInfo, DmReaction } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { chatErrorLabel } from '@/lib/chat/chatErrors';
import { applyReactionToggle } from '@/lib/chat/messages';
import { fromDm } from '@/lib/chat/chatMessage';
import { ChatThreadView } from '@/components/chat/ChatThreadView';
import { MessageComposer } from './MessageComposer';

const TYPING_TTL = 5000;

// Fil d'une conversation privée : chargement, flux SSE, envoi optimiste, réactions, ✓✓,
// « X écrit… », pagination par curseur. Le DESSIN appartient à `ChatThreadView`, partagé avec
// le chat de partie et le groupe d'épreuve — trois rendus avaient divergé, cf. son en-tête.
// Le parent (hub ou widget) rend l'en-tête ; onMeta lui remonte { blocked } pour le menu.
export function MessageThread({ conversationId, token, viewerUserId, other, onMeta, onUnreadCleared, initialDraft }: {
  conversationId: string;
  token: string;
  viewerUserId: string;
  other: DmUserInfo;
  onMeta?: (meta: DmMeta) => void;
  onUnreadCleared?: () => void;
  initialDraft?: string;
}) {
  const { th } = useTheme();
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [meta, setMeta] = useState<DmMeta | null>(null);
  const [typingUntil, setTypingUntil] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [writeBlocked, setWriteBlocked] = useState(false);

  const upsert = useCallback((m: DmMessage) => {
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i === -1) return [...prev, m];
      const next = prev.slice(); next[i] = m; return next;
    });
  }, []);

  const markRead = useCallback(() => {
    api.markConversationRead(conversationId, token)
      .then(() => { window.dispatchEvent(new Event('palova:dm-unread')); onUnreadCleared?.(); })
      .catch(() => {});
  }, [conversationId, token, onUnreadCleared]);

  useEffect(() => {
    let alive = true;
    api.getDmMessages(conversationId, token).then((r) => {
      if (!alive) return;
      setMessages(r.messages); setMeta(r.meta); onMeta?.(r.meta);
    }).catch(() => {});
    markRead();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, token]);

  useEffect(() => {
    const es = new EventSource(conversationStreamUrl(conversationId, token));
    es.onmessage = (e: MessageEvent) => {
      try {
        const evt = JSON.parse(e.data) as { type: string; message?: DmMessage; messageId?: string; reactions?: DmReaction[]; userId?: string; lastReadAt?: string };
        if ((evt.type === 'dm_message' || evt.type === 'dm_deleted') && evt.message) {
          upsert(evt.message);
          if (evt.type === 'dm_message' && evt.message.author.userId !== viewerUserId) { setTypingUntil(0); markRead(); }
        } else if (evt.type === 'dm_reaction' && evt.messageId) {
          setMessages((prev) => prev.map((m) => m.id === evt.messageId ? { ...m, reactions: evt.reactions ?? [] } : m));
        } else if (evt.type === 'dm_read' && evt.userId !== viewerUserId && evt.lastReadAt) {
          setMeta((prev) => prev ? { ...prev, otherLastReadAt: evt.lastReadAt! } : prev);
        } else if (evt.type === 'dm_typing' && evt.userId !== viewerUserId) {
          setTypingUntil(Date.now() + TYPING_TTL);
        }
      } catch { /* ignore */ }
    };
    es.onerror = () => { /* EventSource reconnecte tout seul */ };
    return () => es.close();
  }, [conversationId, token, viewerUserId, upsert, markRead]);

  // L'indicateur « écrit… » expire tout seul.
  useEffect(() => {
    if (!typingUntil) return;
    const t = setTimeout(() => setTypingUntil(0), Math.max(0, typingUntil - Date.now()));
    return () => clearTimeout(t);
  }, [typingUntil]);

  // NOT_CO_MEMBERS a son propre rendu (bandeau permanent « écriture fermée »), le reste passe
  // par le libellé partagé — sans quoi une erreur inconnue échouait sans un mot.
  const handleSendError = (err: unknown) => {
    if ((err as Error | null)?.message === 'NOT_CO_MEMBERS') { setWriteBlocked(true); return; }
    setSendError(chatErrorLabel(err));
  };
  const send = async (body: string) => {
    setSendError(null);
    try { upsert(await api.postDmMessage(conversationId, body, token)); return true; }
    catch (err) { handleSendError(err); return false; }
  };
  const sendImage = async (file: File, caption: string) => {
    setSendError(null);
    try { upsert(await api.uploadDmImage(conversationId, file, caption, token)); return true; }
    catch (err) { handleSendError(err); return false; }
  };
  const typing = () => { api.sendTyping(conversationId, token).catch(() => {}); };

  const toggleReaction = async (messageId: string, emoji: string) => {
    const current = messages.find((x) => x.id === messageId);
    const iReacted = !!current?.reactions.find((r) => r.emoji === emoji)?.userIds.includes(viewerUserId);
    // patch optimiste, réconcilié par la réponse (et par le broadcast SSE)
    setMessages((prev) => prev.map((x) => x.id === messageId ? { ...x, reactions: applyReactionToggle(x.reactions, emoji, viewerUserId) } : x));
    try {
      const reactions = iReacted
        ? await api.removeDmReaction(conversationId, messageId, emoji, token)
        : await api.addDmReaction(conversationId, messageId, emoji, token);
      setMessages((prev) => prev.map((x) => x.id === messageId ? { ...x, reactions } : x));
    } catch { /* le prochain broadcast resynchronisera */ }
  };

  const loadMore = async () => {
    if (!messages.length) return;
    try {
      const r = await api.getDmMessages(conversationId, token, messages[0].id);
      setMessages((prev) => [...r.messages, ...prev]);
      setMeta((prev) => prev ? { ...prev, hasMore: r.meta.hasMore } : r.meta);
    } catch { /* noop */ }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <ChatThreadView
        messages={messages.map((m) => fromDm(m, dmImageUrl(conversationId, m.id, token)))}
        viewerUserId={viewerUserId}
        otherLastReadAt={meta?.otherLastReadAt ?? null}
        can={(_m, mine) => ({ react: true, edit: mine, remove: mine, report: !mine })}
        onSaveEdit={async (m, body) => { upsert(await api.editDmMessage(conversationId, m.id, body, token)); }}
        onDelete={async (m) => { try { upsert(await api.deleteDmMessage(conversationId, m.id, token)); } catch { /* best-effort */ } }}
        onReport={async (m, reason, detail) => { await api.reportDmMessage(conversationId, m.id, reason, detail, token); }}
        onToggleReaction={(m, emoji) => toggleReaction(m.id, emoji)}
        hasMore={meta?.hasMore}
        onLoadMore={loadMore}
        typingLabel={typingUntil > 0 ? `${other.firstName} écrit…` : null}
        empty={(
          <div style={{ textAlign: 'center', color: th.textFaint, fontFamily: th.fontUI, fontSize: 13.5, padding: '24px 0' }}>
            Aucun message. Écrivez le premier !
          </div>
        )}
      />

      {meta?.blocked || writeBlocked ? (
        <div style={{ borderTop: `1px solid ${th.line}`, padding: '14px 16px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, textAlign: 'center' }}>
          {writeBlocked && !meta?.blocked ? 'Vous ne pouvez plus écrire à ce joueur.' : 'Vous ne pouvez pas échanger avec ce membre.'}
        </div>
      ) : (
        <>
          {sendError && (
            <div style={{ padding: '6px 16px 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{sendError}</div>
          )}
          <MessageComposer onSend={send} onSendImage={sendImage} onTyping={typing} initialDraft={initialDraft} />
        </>
      )}
    </div>
  );
}
