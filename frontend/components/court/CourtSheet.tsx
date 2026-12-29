'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { dangerBanner } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { CourtProfile, CourtProfileData } from '@/components/court/CourtProfile';

// Feuille ouverte depuis Réserver (bouton ⓘ à côté du nom d'un terrain) : même composant
// de présentation que /terrains/[id], chargé à l'ouverture seulement (jamais préchargé sur
// le chemin chaud de disponibilité — cf. spec, hasProfile est le seul signal reçu avant ça).
export function CourtSheet({ resourceId, onClose }: { resourceId: string; onClose: () => void }) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const [resource, setResource] = useState<CourtProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setResource(null);
    setError(null);
    api.getResource(resourceId)
      .then((r) => { if (alive) setResource(r); })
      .catch(() => { if (alive) setError('Impossible de charger cette fiche.'); });
    return () => { alive = false; };
  }, [resourceId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-label={resource ? `Fiche — ${resource.name}` : 'Fiche'} aria-modal="true" {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, background: 'rgba(12,10,6,.5)', backdropFilter: 'blur(2px)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(480px, 92vw)', maxHeight: '82vh', overflowY: 'auto', background: th.bg, borderRadius: 20, padding: 18, boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 6, display: 'inline-flex' }}>
            <Icon name="x" size={18} color={th.textMute} />
          </button>
        </div>
        {error ? (
          <div style={dangerBanner(th)}>{error}</div>
        ) : !resource ? (
          <div style={{ padding: '40px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
        ) : (
          <CourtProfile resource={resource} ctaLabel="Voir les disponibilités" onCta={onClose} />
        )}
      </div>
    </div>
  );
}
