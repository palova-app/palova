'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Avatar } from '@/components/ui/Avatar';
import { Chip } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { colorForSeed } from '@/lib/theme/playerColors';
import { api, GroupChatMessage, GroupChatView } from '@/lib/api';
import { groupChatErrorLabel } from '@/lib/chat/groupChat';
import { GroupChatKind, GroupChatThread } from './GroupChatThread';

type LoadedView = Extract<GroupChatView, { exists: true }>;

/**
 * Chrome de la feuille de groupe : voile, en-tête (titre + sourdine + fermeture), bannière de
 * sourdine, panneau « membres ». Le corps (liste, composeur, édition/suppression/signalement,
 * SSE) vit dans `GroupChatThread`, partagé avec le futur volet de la boîte de réception.
 *
 * ⚠️ `GroupChatThread` se charge lui-même : cette feuille ne connaît le groupe (fermé, membres,
 * sourdine) qu'une fois `onLoaded` appelé — avant ça, seuls le titre statique et le bouton de
 * fermeture sont affichés.
 */
export function GroupChatSheet({ kind, slug, objectId, token, viewerUserId, onClose, onMessage }: {
  kind: GroupChatKind;
  slug: string;
  objectId: string;
  token: string;
  viewerUserId: string;
  onClose: () => void;
  onMessage?: (m: GroupChatMessage) => void;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const isDesktop = useIsDesktop();
  const [loaded, setLoaded] = useState<LoadedView | null>(null);
  const [muted, setMuted] = useState(false);
  const [muteBusy, setMuteBusy] = useState(false);
  const [muteError, setMuteError] = useState<string | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const members = loaded?.members ?? [];

  const handleLoaded = (v: LoadedView) => { setLoaded(v); setMuted(!!v.muted); };

  const toggleMute = async () => {
    if (muteBusy) return;
    const next = !muted;
    setMuteBusy(true);
    setMuteError(null);
    // Pas d'optimisme : un interrupteur qui bascule puis revient en arrière est pire que
    // 200 ms d'attente — on ne le montre changé qu'une fois le serveur d'accord.
    try { setMuted((await api.setGroupChatMuted(kind, slug, objectId, next, token)).muted); }
    catch (e) { setMuteError(groupChatErrorLabel(e, 'Le réglage n’a pas pu être enregistré.')); }
    finally { setMuteBusy(false); }
  };

  // Un seul panneau ancré au coin bas-droite à la fois : ce signal ferme le widget DM
  // (DmWidgetHost), sinon les deux s'empilent au même endroit et le dernier monté masque
  // l'autre en silence. Nom d'événement historique (émis aussi par OpenMatchChatSheet) —
  // il vaut « un panneau ancré prend le coin », pas « un chat de partie s'ouvre ».
  useEffect(() => { window.dispatchEvent(new Event('palova:open-match-chat')); }, []);

  return (
    <div role="dialog" aria-label="Groupe de discussion"
      style={{ position: 'fixed', inset: 0, zIndex: 65, display: 'flex',
        ...(isDesktop
          ? { alignItems: 'flex-end', justifyContent: 'flex-end', padding: 24, background: 'transparent', pointerEvents: 'none' }
          : { flexDirection: 'column', justifyContent: 'flex-end', background: 'rgba(0,0,0,0.4)' }) }}
      {...veil}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: th.bg, display: 'flex', flexDirection: 'column', pointerEvents: 'auto',
          minWidth: 0,
          ...(isDesktop
            ? { width: 'min(380px, 92vw)', height: 'min(520px, 80vh)', borderRadius: 20, boxShadow: '0 24px 64px rgba(0,0,0,0.35)' }
            : { width: '100%', maxHeight: '85vh', borderTopLeftRadius: 20, borderTopRightRadius: 20 }) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: `1px solid ${th.line}` }}>
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, flex: 1 }}>Groupe de discussion</span>
          {/* On est inscrit d'office à la clôture : sans ce geste, la seule échappatoire au
              bruit était de couper la catégorie pour TOUS ses groupes, dans les préférences. */}
          {loaded && (
            <button type="button" onClick={toggleMute} disabled={muteBusy}
              aria-pressed={muted}
              aria-label={muted ? 'Réactiver les notifications de ce groupe' : 'Mettre ce groupe en sourdine'}
              title={muted ? 'Notifications coupées — la cloche continue' : 'Couper les emails et les notifications push'}
              style={{ border: 'none', background: 'transparent', cursor: muteBusy ? 'wait' : 'pointer', padding: 2, lineHeight: 0, color: muted ? th.accentInk : th.textMute }}>
              <Icon name={muted ? 'bellOff' : 'bell'} size={17} color={muted ? th.accentInk : th.textMute} />
            </button>
          )}
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 20 }}>×</button>
        </div>

        {muteError && (
          <div style={{ padding: '6px 14px 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{muteError}</div>
        )}

        {muted && (
          <div style={{ padding: '8px 14px', fontFamily: th.fontUI, fontSize: 12, color: th.textMute, borderBottom: `1px solid ${th.line}` }}>
            En sourdine — vous restez dans le groupe, seules les alertes sont coupées.
          </div>
        )}

        {/* Fil d'annonces (paires cachées) : le serveur ne rend que l'hôte et le lecteur —
            « 2 participants » serait faux, donc on ne compte rien. */}
        {members.length > 0 && !loaded?.announceOnly && (
          <>
            <button type="button" onClick={() => setMembersOpen((v) => !v)}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', width: '100%', padding: '0 14px 10px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
              {members.length} participant{members.length > 1 ? 's' : ''} {membersOpen ? '▴' : '▾'}
            </button>
            {membersOpen && (
              // Borné + défilant : à 11 participants la liste dépliée mangeait les deux tiers
              // d'un panneau de 520 px et écrasait le fil de messages.
              <div style={{ padding: '0 14px 12px', display: 'flex', flexDirection: 'column', gap: 8, borderBottom: `1px solid ${th.line}`, maxHeight: 160, overflowY: 'auto' }}>
                {members.map((m) => {
                  const [firstName, lastName = ''] = m.name.split(' ');
                  return (
                    <div key={m.userId} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Avatar firstName={firstName ?? ''} lastName={lastName} avatarUrl={m.avatarUrl} size={24} color={colorForSeed(m.userId)} />
                      <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text, flex: 1 }}>{m.name}</span>
                      {m.isHost && <Chip tone="accent">{kind === 'tournament' ? 'J/A' : 'Organisateur'}</Chip>}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        <GroupChatThread kind={kind} slug={slug} objectId={objectId} token={token} viewerUserId={viewerUserId}
          onLoaded={handleLoaded} onMessage={onMessage} />
      </div>
    </div>
  );
}
