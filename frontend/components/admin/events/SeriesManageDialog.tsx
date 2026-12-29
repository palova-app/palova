'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { Icon } from '@/components/ui/Icon';
import { DateField } from '@/components/ui/DateField';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { periodLabel, resolveExclusionPeriod } from '@/components/admin/ExclusionPeriodsField';
import type { ExclusionPeriod } from '@/lib/api';

interface SeriesManageDialogProps {
  excludedDates: ExclusionPeriod[];
  excludedDatesReady: boolean;
  excludedDatesError: boolean;
  onExtend: (endDate: string) => void;
  onCancelSeries: () => void;
  onExcludePeriod: (period: ExclusionPeriod) => void;
  onClose: () => void;
}

/** Petit panneau « Gérer la série » (prolonger / exclure / annuler en bloc) posé sur une carte AgendaAdminCard. */
export function SeriesManageDialog({ excludedDates, excludedDatesReady, excludedDatesError, onExtend, onCancelSeries, onExcludePeriod, onClose }: SeriesManageDialogProps) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const [newEndDate, setNewEndDate] = useState('');
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [excludeStart, setExcludeStart] = useState('');
  const [excludeEnd, setExcludeEnd] = useState('');

  const btn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 10, padding: '9px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5 };
  const ghost = { border: `1px solid ${th.line}`, cursor: 'pointer', background: 'transparent', color: th.danger, borderRadius: 9, padding: '9px 14px', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 };
  const surfaceBtn = { border: `1px solid ${th.line}`, cursor: 'pointer', background: th.surface2, color: th.text, borderRadius: 9, padding: '8px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700 };

  const addExclusion = () => {
    const period = resolveExclusionPeriod(excludeStart, excludeEnd);
    if (!period) return;
    onExcludePeriod(period);
    setExcludeStart(''); setExcludeEnd('');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }} {...veil}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: th.bgElev, borderRadius: 18, padding: 20, width: 340, maxWidth: '92vw' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 17, color: th.text }}>Gérer la série</div>
          <button aria-label="Fermer" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
            <Icon name="x" size={18} color={th.textMute} />
          </button>
        </div>

        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginBottom: 6 }}>Nouvelle date de fin</div>
        <DateField value={newEndDate} onChange={setNewEndDate} placeholder="date de fin" ariaLabel="Nouvelle date de fin" />
        {newEndDate && excludedDatesReady && excludedDates.length > 0 && (
          <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute, marginTop: 6 }}>
            Sera aussi exclu sur la période prolongée : {excludedDates.map(periodLabel).join(', ')}
          </div>
        )}
        {excludedDatesError && (
          <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.danger, marginTop: 6 }}>
            Impossible de vérifier les périodes déjà exclues — réessaie avant de prolonger.
          </div>
        )}
        <button
          onClick={() => newEndDate && onExtend(newEndDate)}
          disabled={!newEndDate || !excludedDatesReady}
          style={{ ...btn, marginTop: 10, width: '100%', opacity: (newEndDate && excludedDatesReady) ? 1 : 0.5 }}
        >
          Prolonger
        </button>

        <div style={{ borderTop: `1px solid ${th.line}`, marginTop: 18, paddingTop: 14 }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginBottom: 6 }}>Périodes exclues</div>
          {excludedDates.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {excludedDates.map((p, i) => (
                <span key={`${p.start}-${p.end}-${i}`} style={{ border: `1px solid ${th.line}`, borderRadius: 999, padding: '3px 9px', fontFamily: th.fontUI, fontSize: 12, color: th.text, background: th.surface2 }}>
                  {periodLabel(p)}
                </span>
              ))}
            </div>
          ) : (
            <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginBottom: 10 }}>Aucune</div>
          )}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 11, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
              Du
              <DateField value={excludeStart} onChange={setExcludeStart} size="sm" ariaLabel="Début de la période à exclure" />
            </label>
            <label style={{ fontSize: 11, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
              au (optionnel)
              <DateField value={excludeEnd} onChange={setExcludeEnd} size="sm" ariaLabel="Fin de la période à exclure" />
            </label>
            <button type="button" onClick={addExclusion} disabled={!excludeStart} style={{ ...surfaceBtn, opacity: excludeStart ? 1 : 0.5 }}>
              Exclure
            </button>
          </div>
        </div>

        <button onClick={() => setConfirmingCancel(true)} style={{ ...ghost, marginTop: 18, width: '100%' }}>
          Annuler la série
        </button>
      </div>

      {confirmingCancel && (
        <ConfirmDialog
          title="Annuler toute la série ?"
          message="Toutes les occurrences futures seront annulées, y compris celles qui ont déjà des inscrits — les inscrits seront notifiés par email et remboursés si besoin."
          confirmLabel="Confirmer"
          onConfirm={() => { setConfirmingCancel(false); onCancelSeries(); }}
          onCancel={() => setConfirmingCancel(false)}
        />
      )}
    </div>
  );
}
