'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { Icon } from '@/components/ui/Icon';

export type PairSlotKey = 'first' | 'second';
export interface PairSlotValue { userId: string; name: string }

/**
 * Composeur d'un binôme : DEUX emplacements visibles à la fois. Remplace l'enchaînement de deux
 * `MemberPicker` en série, où l'on ne voyait jamais qui avait déjà été choisi — le J/A perdait
 * le fil dès qu'il hésitait sur le second nom.
 *
 * Purement présentationnel : la recherche (`MemberPicker`) est ouverte par l'orchestrateur.
 */
export function PairComposer({ first, second, onOpenSearch, onClear, onConfirm, onClose }: {
  first: PairSlotValue | null;
  second: PairSlotValue | null;
  onOpenSearch: (slot: PairSlotKey) => void;
  onClear: (slot: PairSlotKey) => void;
  onConfirm: (firstUserId: string, secondUserId: string) => void;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const complete = first != null && second != null;

  const slot = (key: PairSlotKey, value: PairSlotValue | null, label: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <button type="button" className="mt-row" onClick={() => onOpenSearch(key)}
        aria-label={value ? `Changer le ${label.toLowerCase()}` : `Choisir le ${label.toLowerCase()}`}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'left',
          minHeight: 56, borderRadius: 12, cursor: 'pointer', fontFamily: th.fontUI, boxSizing: 'border-box',
          padding: '10px 12px',
          border: value ? 'none' : `1.5px dashed ${th.lineStrong}`,
          background: value ? th.surface : 'transparent',
        }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: 0, color: th.textFaint }}>{label}</span>
          <span style={{ display: 'block', fontSize: 14.5, fontWeight: 700, color: value ? th.text : th.textMute, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {value ? value.name : 'Chercher un membre…'}
          </span>
        </span>
      </button>
      {value && (
        <button type="button" className="mt-icon-btn" aria-label={`Retirer ${value.name}`} onClick={() => onClear(key)}
          style={{
            flexShrink: 0, width: 44, height: 44, borderRadius: 12, border: 'none', background: th.surface2,
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <Icon name="x" size={16} color={th.textMute} />
        </button>
      )}
    </div>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Ajouter un binôme" {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, zIndex: 70, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: '100%', maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 9,
        background: th.bg, borderRadius: 18, padding: '14px 14px 16px',
        boxSizing: 'border-box', ['--mt-row-hover' as string]: th.surfaceHi,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>Ajouter un binôme</span>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 18, padding: 4, lineHeight: 1 }}>✕</button>
        </div>

        {slot('first', first, 'Joueur 1')}
        {slot('second', second, 'Joueur 2')}

        <button type="button" disabled={!complete}
          onClick={() => { if (first && second) onConfirm(first.userId, second.userId); }}
          style={{
            marginTop: 4, minHeight: 50, borderRadius: 12, border: 'none',
            background: complete ? th.accent : th.surface2, color: complete ? th.onAccent : th.textFaint,
            cursor: complete ? 'pointer' : 'default', fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700,
          }}>
          Ajouter
        </button>
      </div>
    </div>
  );
}
