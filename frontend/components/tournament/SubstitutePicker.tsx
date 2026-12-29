'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { ACCENTS } from '@/lib/theme/theme';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { colorForSeed } from '@/lib/theme/playerColors';
import type { SubstituteCandidate } from '@/lib/tournament/markTable';

const BENCH_BADGE: Record<string, string> = {
  FORFEIT: 'forfait de son binôme',
  WALK_IN: 'sans binôme',
  WAITLIST_RELEASED: 'sorti d’attente',
};

/**
 * Le vivier : UNE liste, trois origines (banc, liste d'attente, recherche). Le J/A part du
 * problème — le joueur qu'il remplace — et Palova lui présente qui peut prendre la place.
 *
 * La conséquence d'un candidat venu de la liste d'attente est écrite DANS sa ligne, avant le
 * tap : son binôme quitte l'attente et son partenaire tombe au banc. La confirmation elle-même
 * appartient à l'orchestrateur (`MarkTable`), pas à cette feuille.
 *
 * Les inéligibles sont GRISÉS, jamais masqués : une absence inexpliquée se lit comme un bug.
 *
 * Purement présentationnel : ni état ni réseau.
 */
export function SubstitutePicker({ replacedName, candidates, onPick, onContact, onSearch, onClose }: {
  replacedName: string;
  candidates: SubstituteCandidate[];
  onPick: (c: SubstituteCandidate) => void;
  onContact: (c: SubstituteCandidate) => void;
  onSearch: () => void;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const bench = candidates.filter((c) => c.origin === 'BENCH');
  const waiting = candidates.filter((c) => c.origin === 'WAITLIST');

  const row = (c: SubstituteCandidate) => {
    const name = `${c.firstName} ${c.lastName}`.trim();
    const disabled = c.ineligible != null;
    return (
      <div key={c.userId} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button type="button" className={disabled ? undefined : 'mt-row'} disabled={disabled}
          onClick={() => onPick(c)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'left',
            border: 'none', background: th.surface, borderRadius: 12, padding: '10px 12px', minHeight: 56,
            cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1,
            fontFamily: th.fontUI, boxSizing: 'border-box',
          }}>
          <Avatar firstName={c.firstName} lastName={c.lastName} avatarUrl={c.avatarUrl} size={32} color={colorForSeed(c.userId)} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14.5, fontWeight: 700, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {name}
              {c.release?.waitlistPosition != null && (
                <span style={{ fontWeight: 600, color: th.textMute }}> · n&deg; {c.release.waitlistPosition}</span>
              )}
            </span>
            {c.ineligible ? (
              <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: th.textMute, marginTop: 2 }}>{c.ineligible}</span>
            ) : c.origin === 'BENCH' ? (
              <span style={{ display: 'block', fontSize: 11.5, fontWeight: 700, letterSpacing: 0, color: c.benchSource === 'FORFEIT' ? th.danger : th.textFaint, marginTop: 2 }}>
                {BENCH_BADGE[c.benchSource ?? 'WALK_IN']}
              </span>
            ) : (
              <span style={{ display: 'block', fontSize: 12, color: th.textMute, marginTop: 2, lineHeight: 1.3 }}>
                son binôme quitte la liste d&apos;attente, {c.release?.partnerName} passe au banc
              </span>
            )}
          </span>
        </button>
        <button type="button" className="mt-icon-btn" aria-label={`Écrire à ${name}`} onClick={() => onContact(c)}
          style={{
            flexShrink: 0, width: 44, height: 44, borderRadius: 12, border: 'none',
            background: th.surface2, cursor: 'pointer', display: 'inline-flex',
            alignItems: 'center', justifyContent: 'center', WebkitTapHighlightColor: 'transparent',
          }}>
          <Icon name="chat" size={17} color={th.accentInk} />
        </button>
      </div>
    );
  };

  const section = (title: string, rows: SubstituteCandidate[], tone?: string) => rows.length > 0 && (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 7px' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0, color: tone ?? th.textMute }}>{title}</span>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint }}>{rows.length}</span>
        <span style={{ flex: 1, height: 1, background: th.line }} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>{rows.map(row)}</div>
    </>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={`Qui prend la place de ${replacedName} ?`} {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, zIndex: 70, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: '100%', maxWidth: 480, maxHeight: '82vh', display: 'flex', flexDirection: 'column',
        background: th.bg, borderRadius: 18, padding: '14px 14px 16px',
        boxSizing: 'border-box', ['--mt-row-hover' as string]: th.surfaceHi,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>
            Qui prend la place de {replacedName} ?
          </span>
          <button type="button" aria-label="Fermer" onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 18, padding: 4, lineHeight: 1 }}>✕</button>
        </div>

        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {section('Au banc', bench)}
          {section('En liste d’attente', waiting, ACCENTS.violet)}
          {bench.length === 0 && waiting.length === 0 && (
            <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, padding: '16px 4px', textAlign: 'center' }}>
              Personne au banc ni en liste d&apos;attente. Cherchez un membre du club.
            </div>
          )}
        </div>

        <button type="button" onClick={onSearch} className="mt-row"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12,
            minHeight: 50, border: `1.5px dashed ${th.lineStrong}`, borderRadius: 12, background: 'transparent',
            cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.textMute,
          }}>
          <Icon name="search" size={16} color={th.textMute} />
          Chercher un membre
        </button>
      </div>
    </div>
  );
}
