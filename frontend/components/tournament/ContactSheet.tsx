'use client';
import { useEffect, useState } from 'react';
import { api, ConversationSummary } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { playerLabel } from '@/lib/names';
import { MessageThread } from '@/components/chat/MessageThread';

/**
 * La messagerie POSÉE SUR la gestion des binômes, jamais une navigation. Le widget global
 * (`DmWidgetHost`) fait `router.push('/me/messages')` sur mobile : le J/A perdrait son écran en
 * plein pointage. On monte donc `MessageThread` dans une feuille locale, et on n'émet
 * SURTOUT PAS `palova:open-dm` (le host ouvrirait un second panneau par-dessus).
 *
 * La conversation est déjà résolue par l'orchestrateur (route métier `mark-table/contact`) :
 * ce composant ne fait que rendre.
 *
 * GABARIT PARTAGÉ avec les trois autres panneaux de chat (`DmWidgetHost`,
 * `OpenMatchChatSheet`, `GroupChatSheet`) : desktop = widget ancré EN BAS À DROITE,
 * 380×520, sans voile ; mobile = tiroir bas pleine largeur. Une fenêtre de chat se trouve
 * toujours au même endroit — celle-ci arrivait en haut au milieu, en feuille descendante.
 */
export function ContactSheet({ conversation, viewerToken, draft, onClose }: {
  conversation: ConversationSummary;
  viewerToken: string;
  draft: string | undefined;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const isDesktop = useIsDesktop();
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Résolu une seule fois (par tentative) : l'id du viewer ne change pas le temps d'une table
  // de marque. `attempt` n'existe que pour rejouer l'appel depuis « Réessayer » — sans lui, un
  // J/A en 4G courtside sur un blocage réseau resterait bloqué sur « Chargement… » à vie.
  useEffect(() => {
    let alive = true;
    setError(false);
    api.getMyProfile(viewerToken)
      .then((p) => { if (alive) setViewerId(p.id); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [viewerToken, attempt]);

  // Un seul panneau ancré à ce coin à la fois : ce signal ferme le widget DM global
  // (`DmWidgetHost`, monté dans le layout racine, donc plus tard dans le DOM). Sans lui, les
  // deux se recouvriraient exactement et le dernier monté masquerait l'autre en silence.
  useEffect(() => { window.dispatchEvent(new Event('palova:open-match-chat')); }, []);

  return (
    // aria-modal seulement en mobile : en desktop le panneau est ancré sans voile et la page
    // reste cliquable — l'annoncer modal serait faux.
    <div role="dialog" aria-modal={isDesktop ? undefined : true} aria-label={`Écrire à ${playerLabel(conversation.other)}`} {...veil}
      style={{ position: 'fixed', inset: 0, zIndex: 75, display: 'flex',
        ...(isDesktop
          ? { alignItems: 'flex-end', justifyContent: 'flex-end', padding: 24, background: 'transparent', pointerEvents: 'none' }
          : { flexDirection: 'column', justifyContent: 'flex-end', background: 'rgba(0,0,0,.4)' }) }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        display: 'flex', flexDirection: 'column', pointerEvents: 'auto',
        // minWidth:0 — item d'un flex row : sans lui, min-width:auto laisse le min-content du
        // composer gonfler le panneau au-delà des 380 px voulus (cf. DmWidgetHost).
        minWidth: 0, background: th.bg, boxSizing: 'border-box', overflow: 'hidden',
        // Hauteur FIXE en desktop (pas une maxHeight) : les quatre panneaux ancrés au même coin
        // doivent avoir la même taille, sinon « ce n'est pas la même fenêtre ».
        ...(isDesktop
          ? { width: 'min(380px, 92vw)', height: 'min(520px, 80vh)', borderRadius: 20, boxShadow: '0 24px 64px rgba(0,0,0,0.35)' }
          : { width: '100%', maxHeight: '85vh', borderTopLeftRadius: 20, borderTopRightRadius: 20 }) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: `1px solid ${th.line}` }}>
          <Avatar firstName={conversation.other.firstName} lastName={conversation.other.lastName}
            avatarUrl={conversation.other.avatarUrl} size={28} color={colorForSeed(conversation.other.userId)} />
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, color: th.text, flex: 1 }}>
            {playerLabel(conversation.other)}
          </span>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 20 }}>×</button>
        </div>
        {viewerId ? (
          <MessageThread conversationId={conversation.id} token={viewerToken} viewerUserId={viewerId} other={conversation.other} initialDraft={draft} />
        ) : error ? (
          // minHeight : en mobile le panneau n'a plus de hauteur fixe (tiroir bas), `flex: 1`
          // seul laisserait ces deux états s'écraser sur la hauteur de leur texte.
          <div style={{ flex: 1, minHeight: 160, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, fontSize: 13.5, color: th.textFaint, padding: '0 20px', textAlign: 'center' }}>
            Impossible de charger la conversation.
            <button type="button" onClick={() => setAttempt((a) => a + 1)}
              style={{ border: `1px solid ${th.line}`, background: th.surface, color: th.text, borderRadius: 999, padding: '7px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 }}>
              Réessayer
            </button>
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 160, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, fontSize: 13.5, color: th.textFaint }}>Chargement…</div>
        )}
      </div>
    </div>
  );
}
