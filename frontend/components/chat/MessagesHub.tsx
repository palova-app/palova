'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ConversationSummary, DmMeta, DmUserInfo, InboxThread } from '@/lib/api';
import { subscribeNotifications } from '@/lib/notifications/notificationsStream';
import { dmErrorMessage } from '@/lib/chat/messages';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Avatar } from '@/components/ui/Avatar';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { colorForSeed } from '@/lib/theme/playerColors';
import { playerLabel } from '@/lib/names';
import { PlayerLink } from '@/components/player/PlayerLink';
import { InboxList } from './InboxList';
import { MessageThread } from './MessageThread';
import { NewConversationPanel } from './NewConversationPanel';
import { GroupChatThread } from '@/components/chat/GroupChatThread';
import { MatchChatThread } from '@/components/match/MatchChatThread';

/** Un DM ouvert par deeplink (?with=) ou depuis « Nouveau » n'est pas encore dans la liste —
 *  seuls les champs lus par l'en-tête/le corps sont nécessaires ici, jamais `lastMessageAt`/
 *  `unreadCount` (une conversation neuve peut n'avoir aucun message). */
function dmToSelected(c: ConversationSummary): InboxThread {
  return {
    kind: 'dm', id: c.id, club: null, title: playerLabel(c.other),
    avatar: { firstName: c.other.firstName, lastName: c.other.lastName, avatarUrl: c.other.avatarUrl, seed: c.other.userId },
    lastMessage: c.lastMessage, lastMessageAt: c.lastMessageAt ?? '', unreadCount: c.unreadCount,
    state: 'open', stateLabel: null,
  };
}

// QG de la messagerie (/me/messages) : split view desktop (liste ~320px + fil),
// liste → fil plein écran en mobile. Deeplink initialWith = get-or-create + ouverture.
//
// Boîte de réception UNIQUE (2026-09-06) : DM, groupes de tournoi/event et chats de partie —
// trois sources fusionnées côté serveur (api.getInbox), un seul rendu de fil par famille
// (MessageThread / GroupChatThread / MatchChatThread), déjà partagés avec leurs feuilles
// respectives. ⚠️ Un fil d'un AUTRE club se LIT ici (son slug voyage avec lui, `t.club.slug`),
// mais ne se NAVIGUE PAS : aucun lien « voir le tournoi/la partie » n'est posé, il pointerait
// vers un autre hôte.
export function MessagesHub({ token, viewerUserId, clubSlug, initialWith, initialDraft }: {
  token: string;
  viewerUserId: string;
  clubSlug: string | null;
  initialWith?: string | null;
  initialDraft?: string | null;
}) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop(900);
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [selected, setSelected] = useState<InboxThread | null>(null);
  const [meta, setMeta] = useState<DmMeta | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [blockTarget, setBlockTarget] = useState<DmUserInfo | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blocked, setBlocked] = useState<DmUserInfo[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [deeplinkError, setDeeplinkError] = useState<string | null>(null);
  const [listError, setListError] = useState(false);

  useEffect(() => { setNow(new Date()); }, []);

  const reload = useCallback(() => {
    api.getInbox(token).then((rows) => {
      setThreads(rows);
      setListError(false);
      // re-dérive la sélection par (kind, id) stable après reload
      setSelected((prev) => prev ? rows.find((t) => t.kind === prev.kind && t.id === prev.id) ?? prev : prev);
    }).catch(() => setListError(true));
  }, [token]);
  useEffect(() => { reload(); }, [reload]);

  // Live : nouveau message ailleurs → cloche SSE ; lecture locale (DM ou partie) → event window.
  // Le groupe n'émet pas d'événement dédié (Task 8) : sa liste se rafraîchit via onMessage,
  // câblé plus bas sur GroupChatThread.
  useEffect(() => {
    const unsub = subscribeNotifications(token, reload);
    const onLocal = () => reload();
    window.addEventListener('palova:dm-unread', onLocal);
    window.addEventListener('palova:openmatch-unread', onLocal);
    return () => {
      unsub();
      window.removeEventListener('palova:dm-unread', onLocal);
      window.removeEventListener('palova:openmatch-unread', onLocal);
    };
  }, [token, reload]);

  // Deeplink ?with= : get-or-create puis ouverture.
  useEffect(() => {
    if (!initialWith) return;
    api.openConversation(initialWith, token, clubSlug)
      .then((c) => { setDeeplinkError(null); setSelected(dmToSelected(c)); reload(); })
      .catch((err) => setDeeplinkError(dmErrorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWith, token, clubSlug]);

  const doBlock = async (u: DmUserInfo) => {
    try { await api.blockUser(u.userId, token); setMeta((m) => m ? { ...m, blocked: true } : m); }
    catch { /* noop */ }
    finally { setBlockTarget(null); setMenuOpen(false); }
  };
  const openBlocked = async () => {
    setBlockedOpen(true);
    try { setBlocked(await api.listBlockedUsers(token)); } catch { setBlocked([]); }
  };
  const unblock = async (u: DmUserInfo) => {
    try { await api.unblockUser(u.userId, token); setBlocked((prev) => prev.filter((x) => x.userId !== u.userId)); }
    catch { /* noop */ }
  };

  const selectedOther: DmUserInfo | null = selected && selected.kind === 'dm' && selected.avatar
    ? { userId: selected.avatar.seed, firstName: selected.avatar.firstName, lastName: selected.avatar.lastName, avatarUrl: selected.avatar.avatarUrl, pseudo: null }
    : null;

  const threadHeader = selected && (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: `1px solid ${th.line}` }}>
      {!isDesktop && (
        <button type="button" aria-label="Retour" onClick={() => setSelected(null)}
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.text, fontSize: 18, padding: 4 }}>←</button>
      )}
      {selectedOther ? (
        <>
          <Avatar firstName={selectedOther.firstName} lastName={selectedOther.lastName}
            avatarUrl={selectedOther.avatarUrl} size={30} color={colorForSeed(selectedOther.userId)} />
          {/* Raccord messagerie → fiche : depuis un fil, on peut revenir à qui est cette
              personne (niveau, bilan) — les deux surfaces s'ignoraient jusqu'ici. */}
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, flex: 1 }}>
            <PlayerLink userId={selectedOther.userId}>{selected.title}</PlayerLink>
          </span>
          <div style={{ position: 'relative' }}>
            <button type="button" aria-label="Options de la conversation" aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 18, padding: 4 }}>⋮</button>
            {menuOpen && (
              <div role="menu" style={{ position: 'absolute', right: 0, top: '100%', zIndex: 10, background: th.bg,
                boxShadow: `inset 0 0 0 1px ${th.line}, 0 8px 24px rgba(0,0,0,0.18)`, borderRadius: 12, padding: 6, minWidth: 200 }}>
                <button role="menuitem" type="button"
                  onClick={() => (meta?.blocked ? (api.unblockUser(selectedOther.userId, token).then(() => setMeta((m) => m ? { ...m, blocked: false } : m)), setMenuOpen(false)) : setBlockTarget(selectedOther))}
                  style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'transparent',
                    cursor: 'pointer', padding: '9px 12px', fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
                  {meta?.blocked ? 'Débloquer ce membre' : 'Bloquer ce membre'}
                </button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <Icon name={selected.kind === 'group' ? 'chat' : 'calendar'} size={17} color={th.accentInk} />
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, flex: 1 }}>{selected.title}</span>
        </>
      )}
    </div>
  );

  const thread = selected && (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {threadHeader}
      {selected.kind === 'dm' && selectedOther && (
        <MessageThread conversationId={selected.id} token={token} viewerUserId={viewerUserId}
          other={selectedOther} onMeta={setMeta} onUnreadCleared={reload}
          initialDraft={selectedOther.userId === initialWith ? initialDraft ?? undefined : undefined} />
      )}
      {selected.kind === 'group' && selected.groupKind && selected.club && (
        <GroupChatThread kind={selected.groupKind} slug={selected.club.slug} objectId={selected.id}
          token={token} viewerUserId={viewerUserId} onMessage={reload} />
      )}
      {selected.kind === 'match' && selected.club && (
        <MatchChatThread slug={selected.club.slug} reservationId={selected.id} token={token} viewerUserId={viewerUserId} />
      )}
    </div>
  );

  const list = (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderBottom: `1px solid ${th.line}` }}>
        <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>Conversations</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {clubSlug && (
            <button type="button" aria-label="Nouvelle conversation" title="Nouvelle conversation" onClick={() => setNewOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>
              <Icon name="plus" size={13} color={th.accentInk} />Nouveau
            </button>
          )}
          <button type="button" aria-label="Membres bloqués" title="Membres bloqués" onClick={openBlocked}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontFamily: th.fontUI, fontSize: 12.5 }}>
            Bloqués
          </button>
        </div>
      </div>
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {listError && threads.length === 0 ? (
          <div style={{ padding: '24px 20px', textAlign: 'center', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
            Impossible de charger vos conversations.
            <div style={{ marginTop: 10 }}>
              <button onClick={reload} style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '7px 15px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 }}>Réessayer</button>
            </div>
          </div>
        ) : (
          <InboxList threads={threads} selectedId={selected?.id ?? null} now={now} currentClubSlug={clubSlug}
            onSelect={(t) => { setDeeplinkError(null); setSelected(t); }} />
        )}
      </div>
    </div>
  );

  return (
    <div style={{ border: `1px solid ${th.line}`, borderRadius: 16, background: th.bg, overflow: 'hidden',
      display: 'flex', flexDirection: 'column', height: 'min(680px, calc(100vh - 220px))', minHeight: 380 }}>
      {deeplinkError && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
          padding: '8px 14px', background: `${th.danger}1a`, borderBottom: `1px solid ${th.line}`,
          fontFamily: th.fontUI, fontSize: 13, color: th.danger }}>
          <span>{deeplinkError}</span>
          <button type="button" aria-label="Fermer" onClick={() => setDeeplinkError(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.danger, fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {isDesktop ? (
          <>
            <div style={{ width: 320, borderRight: `1px solid ${th.line}`, display: 'flex', flexDirection: 'column', minHeight: 0 }}>{list}</div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {thread ?? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: th.fontUI, fontSize: 14, color: th.textFaint }}>
                  Sélectionnez une conversation
                </div>
              )}
            </div>
          </>
        ) : (
          // minWidth:0 — sans lui, le min-content du composer (textarea+boutons) remonte via
          // min-width:auto et pousse tout le fil hors de la carte sur mobile (bulles rognées).
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>{selected ? thread : list}</div>
        )}
      </div>

      {newOpen && clubSlug && (
        <NewConversationPanel slug={clubSlug} token={token} viewerUserId={viewerUserId}
          onClose={() => setNewOpen(false)}
          onOpened={(c) => { setDeeplinkError(null); setSelected(dmToSelected(c)); reload(); setNewOpen(false); }} />
      )}
      {blockTarget && (
        <ConfirmDialog
          title="Bloquer ce membre"
          message={`${playerLabel(blockTarget)} ne pourra plus vous écrire (et vous non plus). Vous pourrez le débloquer à tout moment.`}
          confirmLabel="Bloquer" cancelLabel="Annuler"
          onConfirm={() => doBlock(blockTarget)}
          onCancel={() => setBlockTarget(null)}
        />
      )}
      {blockedOpen && (
        <div role="dialog" aria-label="Membres bloqués" onClick={() => setBlockedOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: 360, maxWidth: '100%', background: th.bg, border: `1px solid ${th.line}`, borderRadius: 16, padding: 16 }}>
            <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, marginBottom: 10 }}>Membres bloqués</div>
            {blocked.length === 0
              ? <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>Personne n&apos;est bloqué.</div>
              : blocked.map((u) => (
                <div key={u.userId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: `1px solid ${th.line}` }}>
                  <Avatar firstName={u.firstName} lastName={u.lastName} avatarUrl={u.avatarUrl} size={30} color={colorForSeed(u.userId)} />
                  <span style={{ flex: 1, fontFamily: th.fontUI, fontSize: 14, color: th.text }}>{playerLabel(u)}</span>
                  <button type="button" onClick={() => unblock(u)}
                    style={{ border: `1px solid ${th.accent}`, background: 'transparent', color: th.accentInk, borderRadius: 999,
                      padding: '4px 10px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                    Débloquer
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
