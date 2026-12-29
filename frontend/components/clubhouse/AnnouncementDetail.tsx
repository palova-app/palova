'use client';
import { Announcement, assetUrl } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { isSafeHttpUrl } from '@/lib/safeLink';
import { actionLabel } from '@/lib/club/announcementCover';

// L'affiche en grand — lightbox plein écran, seule surface de détail du kiosque. L'affiche
// gagne le CLIC sur la diapo (une seule action là-bas, jamais deux), mais si l'annonce porte
// aussi un vrai lien externe (typiquement une offre), il doit rester atteignable une fois la
// lightbox ouverte — sinon il est purement et simplement perdu (retiré par erreur le
// 2026-07-30, signalé par Emil sur la région Offre du club-house).
export function PosterLightbox({ announcement, onClose }: { announcement: Announcement; onClose: () => void }) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label={announcement.title} {...veil} style={{
      position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(0,0,0,0.85)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 20, cursor: 'zoom-out',
    }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={assetUrl(announcement.imageUrl) ?? ''} alt={announcement.title} onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 12, cursor: 'default' }} />
      <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560, marginTop: 14, textAlign: 'center', cursor: 'default' }}>
        <div style={{ fontFamily: th.fontTitle, fontWeight: 700, fontSize: 18, color: '#fff' }}>{announcement.title}</div>
        {announcement.body && <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: 'rgba(255,255,255,0.8)', marginTop: 6, whiteSpace: 'pre-wrap' }}>{announcement.body}</p>}
        {isSafeHttpUrl(announcement.linkUrl) && (
          <a href={announcement.linkUrl!} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
            style={{ display: 'inline-block', marginTop: 10, fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: '#fff', textDecoration: 'underline' }}>
            {actionLabel(announcement.kind)} →
          </a>
        )}
      </div>
      <button onClick={onClose} aria-label="Fermer" style={{ position: 'absolute', top: 16, right: 16, border: 'none', background: 'rgba(255,255,255,0.15)', color: '#fff', width: 36, height: 36, borderRadius: 99, fontSize: 18, cursor: 'pointer' }}>✕</button>
    </div>
  );
}
