'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { OpenMatchThread } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Icon } from '@/components/ui/Icon';
import { MatchChatThread } from './MatchChatThread';

export interface OpenMatchChatSheetProps {
  slug: string;
  token: string;
  reservationId: string;
  viewerUserId: string;
  onClose: () => void;
}

function fmtTitle(t: OpenMatchThread): string {
  const when = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: t.timezone,
  }).format(new Date(t.startTime)).replace(':', 'h');
  return `${t.resourceName} · ${when}`;
}

/**
 * Chrome de la feuille de partie : voile, en-tête (titre + agrandir + fermeture), geste
 * « un panneau ancré prend le coin bas-droite ». Le corps (liste, composeur, édition/
 * suppression/signalement, SSE) vit dans `MatchChatThread`, partagé avec le futur volet de la
 * boîte de réception.
 *
 * ⚠️ `viewerIsOrganizer`/`canModerate`/`title`/`timezone` ne sont PLUS des props : le corps les
 * porte lui-même depuis son propre chargement (`getChatMessages`, cf. Task 5) — le titre de
 * cette feuille n'apparaît qu'une fois `onLoaded` appelé.
 */
export function OpenMatchChatSheet({ slug, token, reservationId, viewerUserId, onClose }: OpenMatchChatSheetProps) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const [loaded, setLoaded] = useState<OpenMatchThread | null>(null);

  // Ancré au même coin bas-droite (desktop) que le widget DM (DmWidgetHost) — mêmes taille et
  // z-index : les deux se recouvriraient exactement sinon, et le widget DM gagnerait TOUJOURS
  // (monté après <children> dans le layout racine, donc plus tard dans le DOM). Un seul panneau
  // ancré visible à la fois : signaler notre ouverture ferme le widget DM, et se fermer soi-même
  // si un DM s'ouvre pendant qu'on est affiché. `onClose` passe par une ref : on ne veut relancer
  // cet effet (donc ré-émettre l'event) à chaque identité changée d'`onClose`, seulement au montage.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    window.dispatchEvent(new Event('palova:open-match-chat'));
    const onDm = () => onCloseRef.current();
    window.addEventListener('palova:open-dm', onDm);
    return () => window.removeEventListener('palova:open-dm', onDm);
  }, []);

  return (
    <div role="dialog" aria-label="Discussion de la partie"
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex',
        ...(isDesktop
          // Desktop : widget ancré en bas à droite, sans fond grisé — la page reste
          // visible ET cliquable (pointerEvents:none sur l'enveloppe, auto sur le panneau).
          ? { alignItems: 'flex-end', justifyContent: 'flex-end', padding: 24, background: 'transparent', pointerEvents: 'none' }
          : { flexDirection: 'column', justifyContent: 'flex-end', background: 'rgba(0,0,0,0.4)' }) }}
      {...veil}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: th.bg, display: 'flex', flexDirection: 'column', pointerEvents: 'auto',
          // Même gabarit que le widget DM (DmWidgetHost) : hauteur FIXE (pas seulement une
          // maxHeight) — sinon les deux panneaux ancrés au même coin n'ont jamais la même
          // taille selon le nombre de messages, et « ce n'est pas la même fenêtre » saute aux yeux.
          ...(isDesktop
            ? { width: 'min(380px, 92vw)', height: 'min(520px, 80vh)', borderRadius: 20, boxShadow: '0 24px 64px rgba(0,0,0,0.35)' }
            : { width: '100%', maxHeight: '85vh', borderTopLeftRadius: 20, borderTopRightRadius: 20 }) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: `1px solid ${th.line}` }}>
          <Icon name="users" size={18} color={th.accentInk} />
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>
            {loaded ? fmtTitle(loaded) : 'Discussion'}
          </span>
          <button type="button" aria-label="Agrandir" title="Voir en grand"
            onClick={() => { onClose(); router.push(`/parties/${reservationId}?chat=1`); }}
            style={{ marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 15 }}>⤢</button>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 20 }}>×</button>
        </div>

        <MatchChatThread slug={slug} reservationId={reservationId} token={token} viewerUserId={viewerUserId}
          onLoaded={setLoaded} />
      </div>
    </div>
  );
}
