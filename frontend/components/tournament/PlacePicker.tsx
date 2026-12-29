'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { presenceLabel } from '@/lib/tournament/markTable';
import type { OpenSlot } from '@/lib/tournament/markTable';

/**
 * Feuille MIROIR du vivier : on part cette fois du joueur seul, et Palova lui présente les
 * places. Même grammaire — on part du problème (« Marie n'a pas de place ») pour arriver à la
 * solution. Purement présentationnel.
 */
export function PlacePicker({ playerName, slots, lonely, onTakeSlot, onPairWith, onRemove, onClose }: {
  playerName: string;
  slots: OpenSlot[];
  lonely: { userId: string; firstName: string; lastName: string; avatarUrl: string | null }[];
  onTakeSlot: (slot: OpenSlot) => void;
  onPairWith: (userId: string) => void;
  /** Optionnel : absent quand la feuille n'est pas ouverte depuis le banc (pas de cas
   *  d'usage à ce jour, gardé optionnel par prudence). Retrait sec, sans confirmation — même
   *  geste qu'avant Task 14, faible enjeu (un banc se corrige en un tap, cf. `onAddWalkIn`). */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);

  const title = (t: string, n: number) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 7px' }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0, color: th.textMute }}>{t}</span>
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint }}>{n}</span>
      <span style={{ flex: 1, height: 1, background: th.line }} />
    </div>
  );

  const rowStyle = (disabled: boolean) => ({
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' as const,
    border: 'none', background: th.surface, borderRadius: 12, padding: '10px 12px', minHeight: 54,
    cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1,
    fontFamily: th.fontUI, boxSizing: 'border-box' as const,
  });

  return (
    <div role="dialog" aria-modal="true" aria-label={`Où placer ${playerName} ?`} {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, zIndex: 70, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: '100%', maxWidth: 480, maxHeight: '82vh', display: 'flex', flexDirection: 'column',
        background: th.bg, borderRadius: 18, padding: '14px 14px 16px',
        boxSizing: 'border-box', ['--mt-row-hover' as string]: th.surfaceHi,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>Où placer {playerName} ?</span>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 18, padding: 4, lineHeight: 1 }}>✕</button>
        </div>

        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {title('Prendre une place', slots.length)}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {slots.map((s) => (
              <button key={`${s.regId}:${s.side}`} type="button" className={s.ineligible ? undefined : 'mt-row'}
                disabled={s.ineligible != null} onClick={() => onTakeSlot(s)} style={rowStyle(s.ineligible != null)}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14.5, fontWeight: 700, color: th.text }}>
                    à la place de {s.playerName}
                  </span>
                  <span style={{ display: 'block', fontSize: 12, color: th.textMute, marginTop: 2 }}>
                    avec {s.partnerName} · {s.ineligible ?? presenceLabel(s.presence)}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {lonely.length > 0 && (
            <>
              {title('Faire un binôme', lonely.length)}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {lonely.map((l) => (
                  <button key={l.userId} type="button" className="mt-row" onClick={() => onPairWith(l.userId)} style={rowStyle(false)}>
                    <Avatar firstName={l.firstName} lastName={l.lastName} avatarUrl={l.avatarUrl} size={32} color={colorForSeed(l.userId)} />
                    <span style={{ fontSize: 14.5, fontWeight: 700, color: th.text }}>avec {l.firstName} {l.lastName}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {onRemove && (
          <button type="button" onClick={onRemove}
            style={{
              alignSelf: 'flex-start', border: 'none', background: 'transparent', cursor: 'pointer',
              marginTop: 6, padding: '8px 2px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
              color: th.textMute, textDecoration: 'underline', textUnderlineOffset: 3,
            }}>
            Retirer {playerName} du banc
          </button>
        )}
      </div>
    </div>
  );
}
