'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import type { MarkTableLogEntry } from '@/lib/api';

const LABELS: Record<string, (d: Record<string, unknown>) => string> = {
  CHECK_IN: (d) => `${d.playerName} pointé ${d.presence === 'PRESENT' ? 'présent' : d.presence === 'ABSENT' ? 'absent' : 'non vu'}`,
  FORFEIT: (d) => `${d.forfeitedName} forfait — ${d.remainingName} au banc`,
  REPLACE: (d) => `${d.newName} remplace ${d.removedName}`,
  PAIR: (d) => `${d.nameA} & ${d.nameB} appariés`,
  ADD_LATE: (d) => `${d.nameA ?? d.playerName} ${d.nameB ? `& ${d.nameB} ` : ''}ajouté${d.nameB ? 's' : ''}`,
  PROMOTE: (d) => `${d.nameA} & ${d.nameB} promus`,
  CONVOCATIONS_SENT: (d) => `Convocations envoyées (${d.count} paire${Number(d.count) > 1 ? 's' : ''})`,
  REMOVE: (d) => `${d.nameA} & ${d.nameB} retirés`,
};

/**
 * Journal repliable des interventions J/A sur la table de marque (pointage, forfait,
 * remplacement, appariement, retardataire, promotion) — alimenté par `view.recentLog`.
 * Replié par défaut : c'est une pièce justificative (« qui a déclaré ce forfait ? »), pas un
 * outil de pointage — il ne doit pas disputer l'écran à la grille.
 */
export function MarkTableJournal({ entries }: { entries: MarkTableLogEntry[] }) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ background: th.surface, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${th.line}`, overflow: 'hidden' }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 44, border: 'none',
          background: 'transparent', cursor: 'pointer', padding: '0 13px', fontFamily: th.fontUI,
          fontSize: 11, fontWeight: 600, letterSpacing: 0, color: th.textMute, 
        }}>
        Journal
        {entries.length > 0 && (
          <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint, textTransform: 'none', letterSpacing: 0 }}>
            {entries.length}
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .18s ease' }}>
          <Icon name="chevR" size={15} color={th.textFaint} />
        </span>
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', padding: '0 13px 10px' }}>
          {entries.length === 0
            ? <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, padding: '4px 0 6px' }}>Aucune intervention.</span>
            : entries.map((e) => (
              <div key={e.id} style={{ display: 'flex', gap: 9, padding: '7px 0', borderTop: `1px solid ${th.line}` }}>
                <span style={{ fontFamily: th.fontMono, fontSize: 11.5, color: th.textFaint, flexShrink: 0, paddingTop: 1 }}>
                  {new Date(e.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.4 }}>
                  {LABELS[e.kind]?.(e.data) ?? e.kind}
                  <span style={{ color: th.textFaint }}> — {e.actorName ?? 'système'}</span>
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
