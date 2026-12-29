'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, chatStreamUrl, openMatchChatImageUrl, OpenMatchMessage, OpenMatchThread } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { chatErrorLabel } from '@/lib/chat/chatErrors';
import { fromMatch } from '@/lib/chat/chatMessage';
import { ChatThreadView } from '@/components/chat/ChatThreadView';
import { MessageComposer } from '@/components/chat/MessageComposer';

/**
 * Corps du fil de partie ouverte : chargement, flux SSE, envoi, et le composeur (ou la
 * bannière de fil archivé). Le DESSIN appartient à `ChatThreadView`, partagé avec la
 * messagerie privée et le groupe d'épreuve.
 *
 * Se charge LUI-MÊME (`getChatMessages`) — il porte son propre contexte (titre, fuseau, droit
 * de modérer), que le serveur calcule : plus besoin qu'un parent les lui passe en props. Monté
 * aussi bien par `OpenMatchChatSheet` (feuille) que par le volet de la boîte de réception.
 *
 * `onLoaded` remonte le contexte chargé au chrome qui en a besoin pour son en-tête (titre).
 */
export function MatchChatThread({ slug, reservationId, token, viewerUserId, onLoaded }: {
  slug: string;
  reservationId: string;
  token: string;
  viewerUserId: string;
  onLoaded?: (thread: OpenMatchThread) => void;
}) {
  const { th } = useTheme();
  const [thread, setThread] = useState<OpenMatchThread | null>(null);
  const [messages, setMessages] = useState<OpenMatchMessage[]>([]);
  const [sendError, setSendError] = useState<string | null>(null);

  const upsert = useCallback((m: OpenMatchMessage) => {
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i === -1) return [...prev, m];
      const next = prev.slice(); next[i] = m; return next;
    });
  }, []);

  const markRead = useCallback(() => {
    // ⚠️ Dispatch préservé de l'ancien doOpenChat (useOpenMatchActions) : c'est ce qui éteint
    // la pastille 💬 dès l'ouverture, sans attendre le prochain rafraîchissement de nav.
    api.markInboxRead('match', reservationId, token)
      .then(() => window.dispatchEvent(new Event('palova:openmatch-unread')))
      .catch(() => {});
  }, [reservationId, token]);

  useEffect(() => {
    let alive = true;
    api.getChatMessages(slug, reservationId, token)
      .then((t) => {
        if (!alive) return;
        setThread(t);
        setMessages(t.messages);
        onLoaded?.(t);
        markRead();
      })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, reservationId, token]);

  useEffect(() => {
    const es = new EventSource(chatStreamUrl(slug, reservationId, token));
    es.onmessage = (e: MessageEvent) => {
      try {
        const evt = JSON.parse(e.data) as { type: string; message?: OpenMatchMessage };
        if ((evt.type === 'chat_message' || evt.type === 'chat_deleted') && evt.message) {
          upsert(evt.message);
          if (evt.type === 'chat_message' && evt.message.author.userId !== viewerUserId) markRead();
        }
      } catch { /* ignore */ }
    };
    es.onerror = () => { /* EventSource reconnecte tout seul */ };
    return () => es.close();
  }, [slug, reservationId, token, upsert, viewerUserId, markRead]);

  // Toute erreur d'envoi se dit. Avant, seul RATE_LIMITED était traité : une partie annulée
  // pendant qu'on écrivait, une adhésion suspendue ou une coupure réseau échouaient en
  // SILENCE — on appuyait sur envoyer et rien ne se passait.
  const handleSendError = (err: unknown) => {
    setSendError(chatErrorLabel(err));
    // Le fil vient peut-être d'être archivé sous nos pieds : on referme la saisie.
    if ((err as Error | null)?.message === 'MATCH_CHAT_CLOSED') setThread((t) => (t ? { ...t, canWrite: false } : t));
  };
  const send = async (body: string) => {
    setSendError(null);
    try { upsert(await api.postChatMessage(slug, reservationId, body, token)); return true; }
    catch (err) { handleSendError(err); return false; }
  };
  const sendImage = async (file: File, caption: string) => {
    setSendError(null);
    try { upsert(await api.uploadChatImage(slug, reservationId, file, caption, token)); return true; }
    catch (err) { handleSendError(err); return false; }
  };

  if (!thread) return null;
  const { canWrite, canModerate, timezone } = thread;

  return (
    <>
      <ChatThreadView
        messages={messages.map((m) => fromMatch(m, openMatchChatImageUrl(slug, reservationId, m.id, token)))}
        viewerUserId={viewerUserId}
        timezone={timezone}
        showAuthorName
        // Modifier suit le droit d'écriture (le serveur refuse sur un fil archivé) ;
        // Supprimer et Signaler restent, eux, toujours offerts.
        can={(_m, mine) => ({ edit: mine && canWrite, remove: mine || canModerate, report: !mine })}
        onSaveEdit={async (m, body) => { upsert(await api.editChatMessage(slug, reservationId, m.id, body, token)); }}
        onDelete={async (m) => {
          // échouait en silence : le message restait, sans un mot
          try { upsert(await api.deleteChatMessage(slug, reservationId, m.id, token)); }
          catch (err) { setSendError(chatErrorLabel(err)); }
        }}
        onReport={async (m, reason, detail) => { await api.reportChatMessage(slug, reservationId, m.id, reason, detail, token); }}
        empty={(
          <div style={{ textAlign: 'center', color: th.textFaint, fontFamily: th.fontUI, fontSize: 13.5, padding: '24px 0' }}>
            Aucun message. Lancez la discussion !
          </div>
        )}
      />

      {sendError && (
        <div style={{ padding: '6px 16px 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{sendError}</div>
      )}
      {canWrite ? (
        <MessageComposer onSend={send} onSendImage={sendImage} onTyping={() => {}} />
      ) : (
        // Le fil reste OUVERT en lecture : les messages d'une partie annulée sont souvent
        // ce qui explique l'annulation. On retire la saisie, jamais l'historique.
        <div style={{ padding: '12px 16px', borderTop: `1px solid ${th.line}`, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, textAlign: 'center' }}>
          Cette partie est terminée ou annulée — la discussion reste consultable.
        </div>
      )}
    </>
  );
}
