'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { colorForSeed } from '@/lib/theme/playerColors';
import type { MarkTableBenchEntry } from '@/lib/api';

/**
 * Barre du banc, ancrée en bas d'écran — les joueurs sans binôme (forfait du partenaire, ou
 * retardataire arrivé seul). Tap sur un joueur = ouvre sa feuille (« Où placer X ? »). Le banc
 * n'arme plus de mode de sélection : la grille continue de pointer en permanence.
 *
 * Purement présentationnelle : ni état ni réseau — le parent possède l'ouverture de la feuille.
 */
export function BenchBar({ bench, onTapPlayer, onAddWalkIn }: {
  bench: MarkTableBenchEntry[];
  onTapPlayer: (userId: string) => void;
  onAddWalkIn: () => void;
}) {
  const { th } = useTheme();

  return (
    <div style={{
      position: 'sticky', bottom: 0, zIndex: 30, background: th.surface,
      borderRadius: '18px 18px 0 0', boxShadow: `0 -1px 0 ${th.line}, 0 -6px 24px rgba(0,0,0,.10)`,
      padding: '11px 16px calc(13px + env(safe-area-inset-bottom))',
      display: 'flex', flexDirection: 'column', gap: 9,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0, color: th.textMute, flexShrink: 0 }}>
          Banc
        </span>
        {bench.length > 0 && (
          <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint }}>{bench.length}</span>
        )}
      </div>

      <div className="sp-scroll-x" style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        {bench.length === 0 && (
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, alignSelf: 'center' }}>
            Personne au banc.
          </span>
        )}
        {bench.map((b) => (
          <button key={b.userId} type="button" className="mt-row" onClick={() => onTapPlayer(b.userId)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, height: 46,
              border: 'none', cursor: 'pointer', borderRadius: 23, padding: '0 14px 0 6px',
              background: th.surface2, boxShadow: `inset 0 0 0 1px ${th.line}`,
              fontFamily: th.fontUI, transition: 'background .15s ease, box-shadow .15s ease',
            }}>
            <Avatar firstName={b.firstName} lastName={b.lastName} avatarUrl={b.avatarUrl} size={34} color={colorForSeed(b.userId)} />
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
              <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.15, color: th.text, whiteSpace: 'nowrap' }}>
                {b.firstName} {b.lastName}
              </span>
              <span style={{
                fontSize: 9.5, fontWeight: 600, letterSpacing: 0, lineHeight: 1,
                color: b.source === 'FORFEIT' ? th.danger : th.textFaint, whiteSpace: 'nowrap',
              }}>{b.source === 'FORFEIT' ? 'forfait' : b.source === 'WAITLIST_RELEASED' ? 'sorti d’attente' : 'sans binôme'}</span>
            </span>
          </button>
        ))}
        <button type="button" onClick={onAddWalkIn} className="mt-row" aria-label="Ajouter un retardataire"
          style={{
            display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0, height: 46,
            border: `1.5px dashed ${th.lineStrong}`, background: 'transparent', cursor: 'pointer',
            borderRadius: 23, padding: '0 15px', fontFamily: th.fontUI, fontSize: 12.5,
            fontWeight: 700, color: th.textMute,
          }}>
          <Icon name="plus" size={15} color={th.textMute} />
          Retardataire
        </button>
      </div>
    </div>
  );
}
