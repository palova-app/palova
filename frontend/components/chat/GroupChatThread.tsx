'use client';
import { useCallback, useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { api, groupChatStreamUrl, GroupChatMessage, GroupChatView } from '@/lib/api';
import { groupChatErrorLabel, groupChatImageUrl } from '@/lib/chat/groupChat';
import { fromGroup } from '@/lib/chat/chatMessage';
import { ChatThreadView } from '@/components/chat/ChatThreadView';
import { MessageComposer } from '@/components/chat/MessageComposer';

export type GroupChatKind = 'tournament' | 'event';
type LoadedView = Extract<GroupChatView, { exists: true }>;

// Ce que le lecteur découvre en ouvrant un groupe encore vide. Volontairement muet sur la
// durée de vie du groupe : le club peut le fermer quand il veut, rien ne doit le promettre.
const EMPTY_HINT: Record<GroupChatKind, string> = {
  tournament: 'Il réunit les inscrits et le juge-arbitre : horaires, covoiturage, dernières infos.',
  event: "Il réunit les inscrits et l'organisateur : horaires, covoiturage, dernières infos.",
};

function bindApi(kind: GroupChatKind, slug: string, objectId: string, token: string) {
  const edit = (messageId: string, body: string) => api.editGroupChatMessage(kind, slug, objectId, messageId, body, token);
  const remove = (messageId: string) => api.deleteGroupChatMessage(kind, slug, objectId, messageId, token);
  return kind === 'tournament'
    ? {
        edit, remove,
        get: () => api.getTournamentGroupChat(slug, objectId, token),
        send: (body: string) => api.postTournamentGroupChatMessage(slug, objectId, body, token),
        sendImage: (file: File, caption: string) => api.uploadTournamentGroupChatImage(slug, objectId, file, caption, token),
      }
    : {
        edit, remove,
        get: () => api.getEventGroupChat(slug, objectId, token),
        send: (body: string) => api.postEventGroupChatMessage(slug, objectId, body, token),
        sendImage: (file: File, caption: string) => api.uploadEventGroupChatImage(slug, objectId, file, caption, token),
      };
}

/**
 * Corps du groupe de discussion (tournoi/event) : chargement, flux SSE, envoi, et le composeur
 * (ou la bannière « Fermé »). Le DESSIN appartient à `ChatThreadView`, partagé avec la
 * messagerie privée et le chat de partie — ce fil-ci n'avait NI bulle NI heure, et son propre
 * champ de saisie sur une seule ligne, sans aperçu de photo.
 *
 * Se charge LUI-MÊME (`getTournamentGroupChat`/`getEventGroupChat`) — il a besoin de `members`
 * pour dériver `viewerIsHost`, et le volet de la boîte de réception ne l'a pas pour un fil d'un
 * autre club. Monté aussi bien par `GroupChatSheet` (feuille) que par le hub — UN SEUL rendu.
 *
 * `onLoaded` remonte la vue chargée (titre implicite, état fermé, membres, sourdine) au chrome
 * qui en a besoin pour son en-tête ; `onMessage` fait remonter chaque message canonique.
 *
 * ⚠️ Le geste « un panneau ancré prend le coin bas-droite » (`palova:open-match-chat`) N'EST
 * PAS ici : il appartient au chrome (la feuille), jamais au corps — monté dans le volet du
 * hub, dont le volet droit n'est pas ancré, il fermerait le widget DM pour rien.
 */
export function GroupChatThread({ kind, slug, objectId, token, viewerUserId, onLoaded, onMessage }: {
  kind: GroupChatKind;
  slug: string;
  objectId: string;
  token: string;
  viewerUserId: string;
  onLoaded?: (view: LoadedView) => void;
  onMessage?: (m: GroupChatMessage) => void;
}) {
  const { th } = useTheme();
  const bound = bindApi(kind, slug, objectId, token);
  const [view, setView] = useState<LoadedView | null>(null);
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const members = view?.members ?? [];
  // L'hôte (J/A ou organisateur) peut retirer le message d'un autre — le staff aussi, côté
  // serveur, mais il passe par /admin/moderation, jamais par ce fil.
  const viewerIsHost = members.some((m) => m.userId === viewerUserId && m.isHost);

  const upsert = useCallback((m: GroupChatMessage) => {
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i === -1) return [...prev, m];
      const next = prev.slice(); next[i] = m; return next;
    });
    onMessage?.(m);
  }, [onMessage]);

  const markRead = useCallback(() => {
    api.markInboxRead('group', objectId, token, kind).catch(() => {});
  }, [objectId, token, kind]);

  useEffect(() => {
    let alive = true;
    bound.get().then((v) => {
      if (!alive || !v.exists) return;
      setView(v);
      setMessages(v.messages);
      onLoaded?.(v);
      markRead();
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, slug, objectId, token]);

  useEffect(() => {
    const es = new EventSource(groupChatStreamUrl(kind, slug, objectId, token));
    es.onmessage = (e: MessageEvent) => {
      try {
        const evt = JSON.parse(e.data) as { type: string; message?: GroupChatMessage };
        if ((evt.type === 'group_chat_message' || evt.type === 'group_chat_deleted') && evt.message) {
          upsert(evt.message);
          if (evt.type === 'group_chat_message' && evt.message.authorId !== viewerUserId) markRead();
        }
      } catch { /* ignore */ }
    };
    es.onerror = () => { /* EventSource reconnecte tout seul */ };
    return () => es.close();
  }, [kind, slug, objectId, token, upsert, viewerUserId, markRead]);

  const send = async (body: string) => {
    setError(null);
    try { upsert(await bound.send(body)); return true; }
    catch (e) { setError(groupChatErrorLabel(e)); return false; }
  };

  const sendImage = async (file: File, caption: string) => {
    setError(null);
    try { upsert(await bound.sendImage(file, caption)); return true; }
    catch (e) { setError(groupChatErrorLabel(e)); return false; }
  };

  if (!view) return null;

  return (
    <>
      <ChatThreadView
        messages={messages.map((m) => fromGroup(m, groupChatImageUrl(kind, slug, objectId, m.id, token)))}
        viewerUserId={viewerUserId}
        showAuthorName
        // Miroir du serveur : l'édition suit le groupe ouvert, la suppression reste offerte
        // (l'hôte doit pouvoir retirer un message même une fois le groupe fermé).
        can={(_m, mine) => ({ edit: mine && !view.closed, remove: mine || viewerIsHost, report: !mine })}
        onSaveEdit={async (m, body) => { upsert(await bound.edit(m.id, body)); }}
        onDelete={async (m) => {
          try { upsert(await bound.remove(m.id)); }
          catch (e) { setError(groupChatErrorLabel(e, 'Échec de la suppression, réessayez.')); }
        }}
        onReport={async (m, reason, detail) => { await api.reportGroupChatMessage(kind, slug, objectId, m.id, reason, detail, token); }}
        empty={(
          <div style={{ textAlign: 'center', color: th.textFaint, fontFamily: th.fontUI, padding: '24px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <Icon name="chat" size={26} color={th.textFaint} />
            <span style={{ fontSize: 13.5, color: th.textMute, fontWeight: 600 }}>Aucun message. Lancez la discussion !</span>
            <span style={{ fontSize: 12.5, lineHeight: 1.45, maxWidth: 260 }}>{EMPTY_HINT[kind]}</span>
          </div>
        )}
      />

      {view.closed ? (
        <div style={{ padding: '10px 14px', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, borderTop: `1px solid ${th.line}` }}>
          Fermé{view.closedByName ? ` par ${view.closedByName}` : ''}.
        </div>
      ) : view.announceOnly ? (
        // Le J/A cache les paires jusqu'au jour J : le groupe n'est qu'un fil d'annonces (le
        // serveur refuserait l'envoi). Le DIRE, plutôt qu'un champ qui échoue au premier envoi.
        <div style={{ padding: '10px 14px', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, borderTop: `1px solid ${th.line}` }}>
          Seul le juge-arbitre écrit dans ce groupe.
        </div>
      ) : (
        <>
          {error && (
            <div style={{ padding: '6px 12px 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{error}</div>
          )}
          <MessageComposer onSend={send} onSendImage={sendImage} onTyping={() => {}} placeholder="Écrire au groupe…" />
        </>
      )}
    </>
  );
}
