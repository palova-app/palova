'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Chip } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { colorForSeed } from '@/lib/theme/playerColors';
import { InboxThread } from '@/lib/api';
import { inboxPreview } from '@/lib/chat/messages';
import { relativeTime } from '@/lib/notifications/notifications';

// Nombre de fils rendus avant de replier le reste derrière « Charger plus » — l'API n'a aucune
// limite (même mécanique que l'ex-ConversationList, « Passées »/Mon agenda).
const INBOX_PAGE_SIZE = 20;

/** Boîte de réception unique : DM, groupes de tournoi/event, chats de partie — triés par
 *  récence par l'appelant (`InboxService.list`). Avatar coloré si connu (DM), sinon pastille
 *  d'icône (groupe/partie) ; marqueur « autre club » (chip teintée à l'accent du club) pour
 *  tout fil dont le club diffère du club courant — jamais pour un DM (`club: null`).
 *  `now` posé par le parent en effet (hydration-safe) ; null au 1er rendu → pas d'heure. */
export function InboxList({ threads, selectedId, now, currentClubSlug, onSelect }: {
  threads: InboxThread[];
  selectedId: string | null;
  now: Date | null;
  currentClubSlug: string | null;
  onSelect: (t: InboxThread) => void;
}) {
  const { th } = useTheme();
  const [visibleCount, setVisibleCount] = useState(INBOX_PAGE_SIZE);
  if (threads.length === 0) {
    return (
      <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, padding: '24px 16px', textAlign: 'center' }}>
        Aucune conversation. Écrivez à un membre depuis « Mes amis », une partie ou l&apos;annuaire.
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {threads.slice(0, visibleCount).map((t) => {
        const otherClub = t.club && t.club.slug !== currentClubSlug ? t.club : null;
        return (
          <button key={`${t.kind}:${t.id}`} type="button" onClick={() => onSelect(t)}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', textAlign: 'left',
              border: 'none', cursor: 'pointer', borderBottom: `1px solid ${th.line}`,
              background: selectedId === t.id ? th.surface : 'transparent',
              borderLeft: selectedId === t.id ? `3px solid ${th.accent}` : '3px solid transparent' }}>
            {t.avatar ? (
              <Avatar firstName={t.avatar.firstName} lastName={t.avatar.lastName} avatarUrl={t.avatar.avatarUrl}
                size={38} color={colorForSeed(t.avatar.seed)} />
            ) : (
              <span style={{ width: 38, height: 38, borderRadius: '50%', background: th.surface2,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon name={t.kind === 'group' ? 'chat' : 'calendar'} size={17} color={th.textMute} />
              </span>
            )}
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span style={{ fontFamily: th.fontUI, fontWeight: t.unreadCount > 0 ? 700 : 600, fontSize: 14.5, color: th.text,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.title}
                  </span>
                  {otherClub && <Chip color={otherClub.accentColor}>{otherClub.name}</Chip>}
                </span>
                {now && t.lastMessageAt && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, whiteSpace: 'nowrap' }}>
                    {relativeTime(t.lastMessageAt, now)}
                  </span>
                )}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 1 }}>
                <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 13,
                  color: t.unreadCount > 0 ? th.text : th.textMute, fontWeight: t.unreadCount > 0 ? 600 : 400,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                  {inboxPreview(t)}
                </span>
                {t.stateLabel && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, whiteSpace: 'nowrap' }}>
                    {t.stateLabel}
                  </span>
                )}
              </span>
            </span>
            {t.unreadCount > 0 && (
              <span style={{ background: th.danger, color: '#fff', borderRadius: 999, minWidth: 20, height: 20,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, padding: '0 6px' }}>
                {t.unreadCount > 99 ? '99+' : t.unreadCount}
              </span>
            )}
          </button>
        );
      })}
      {threads.length > visibleCount && (
        <button type="button" onClick={() => setVisibleCount((v) => v + INBOX_PAGE_SIZE)} style={{
          margin: '8px 12px', padding: '9px 0', borderRadius: 10,
          border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer',
          fontFamily: th.fontUI, fontWeight: 600,
        }}>Charger plus</button>
      )}
    </div>
  );
}
